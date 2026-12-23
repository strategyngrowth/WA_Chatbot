// Menghasilkan jawaban dengan Claude, dibatasi hanya pada informasi yang ada
// di knowledge base (retrieval-augmented generation sederhana).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Anthropic from "@anthropic-ai/sdk";
import { retrieveRelevantChunks } from "./retrieval.js";
import { getRmaAvailability, formatAvailabilityForPrompt, isAcuityConfigured } from "./acuity.js";
import {
  markWorkingVisaAssessmentAsked,
  markLeadGenerated,
  getFullConversationForLead,
  getContactContext,
  updateInitialAssessment,
  setContactVisaCategory,
  markQualified,
  setInsightlyLeadId,
  setBookingPendingEmail,
} from "./memory.js";
import { detectLanguage, polishReply } from "./language.js";
import { createInsightlyLead, isInsightlyConfigured, extractPhoneFromJid, LEAD_SUMMARY_MAX_CHARS } from "./insightly.js";
import {
  getActiveTicketForJid,
  createCaseTicketForJid,
  resolveCaseManagerCategory,
} from "./dashboard-sync.js";
import {
  assessmentCategoryForVisa,
  createAssessmentAnswers,
  detectFamilyVisaSubtype,
  extractAssessmentUpdates,
  getFamilySupportingDocuments,
  getAssessmentFormText,
  getMissingAssessmentFields,
  getNextAssessmentQuestion,
} from "./initial-assessment.js";
import { syncCompleteInitialAssessment } from "./assessment-sync.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const CONSULTATION_FEES = JSON.parse(
  fs.readFileSync(path.join(__dirname, "../data/consultation-fees.json"), "utf-8")
);

const CONSULTATION_LINKS = JSON.parse(
  fs.readFileSync(path.join(__dirname, "../data/consultation-links.json"), "utf-8")
);

const VISA_FEES = JSON.parse(fs.readFileSync(path.join(__dirname, "../data/visa-fees.json"), "utf-8"));
const VISA_FEE_STALE_AFTER_DAYS = 180;

const AUSTRALIA_CONTEXT_PATTERN =
  /\b(?:visa|immigration|imigrasi|migrasi|migration|holiday|liburan|berlibur|visitor|tourist|australia|australian|perth|sydney|melbourne|brisbane|adelaide|canberra|darwin)\b/i;
const AUSTRALIA_TRAVEL_INTENT_PATTERN =
  /\b(?:liburan|berlibur|holiday|wisata|berwisata|tourism|tourist|visitor|kunjungan|berkunjung|visit|travel|trip)\b/i;
const AUSTRALIA_DESTINATION_PATTERN =
  /\b(?:australia|perth|sydney|melbourne|brisbane|adelaide|canberra|darwin|gold coast)\b/i;

const COMMON_CHAT_SHORTHANDS = [
  [/\b(?:gak|gk|ga|nggak|enggak)\b/gi, "tidak"],
  [/\bsy\b/gi, "saya"],
  [/\byg\b/gi, "yang"],
  [/\b(?:klo|kalo)\b/gi, "kalau"],
  [/\bkrn\b/gi, "karena"],
  [/\bbgt\b/gi, "banget"],
  [/\b(?:udh|udah)\b/gi, "sudah"],
  [/\bblm\b/gi, "belum"],
  [/\bbln\b/gi, "bulan"],
  [/\bthn\b/gi, "tahun"],
  [/\btgl\b/gi, "tanggal"],
  [/\b(?:gmn|gimana)\b/gi, "bagaimana"],
  [/\bbrp\b/gi, "berapa"],
  [/\bskrg\b/gi, "sekarang"],
  [/\bdgn\b/gi, "dengan"],
  [/\butk\b/gi, "untuk"],
];

export function normalizeMessageForUnderstanding(userMessage, history = []) {
  const message = String(userMessage || "");
  const conversationText = [message, ...(history || []).map((entry) => entry?.content || "")].join(" ");
  let normalized = message;

  if (AUSTRALIA_CONTEXT_PATTERN.test(conversationText)) {
    normalized = normalized.replace(/\b(?:au|aus)\b/gi, "Australia");
  }

  for (const [pattern, replacement] of COMMON_CHAT_SHORTHANDS) {
    normalized = normalized.replace(pattern, replacement);
  }

  return normalized;
}

function formatVisaFeeForPrompt(userMessage) {
  const lower = userMessage.toLowerCase();

  const partnerGenericKeywords = ["partner visa", "partner migration", "visa pasangan", "visa partner"];
  const partnerSpecificQualifiers = [
    "309", "100", "820", "801",
    "onshore", "offshore", "luar negeri", "di australia", "overseas",
  ];
  const isGenericPartnerQuery =
    partnerGenericKeywords.some((k) => lower.includes(k)) &&
    !partnerSpecificQualifiers.some((k) => lower.includes(k));

  if (isGenericPartnerQuery && VISA_FEES.visas?.["309-100"] && VISA_FEES.visas?.["820-801"]) {
    const ref = VISA_FEES.visas["309-100"];
    const verifiedAt = VISA_FEES.verifiedAt ? new Date(VISA_FEES.verifiedAt) : null;
    const daysSinceVerified = verifiedAt ? Math.floor((Date.now() - verifiedAt.getTime()) / 86400000) : null;
    const isStale = daysSinceVerified === null || daysSinceVerified > VISA_FEE_STALE_AFTER_DAYS || Number.isNaN(daysSinceVerified);

    if (isStale) {
      return `Pelanggan menanyakan biaya Partner Visa secara umum (belum menyebut apply dari luar negeri/subclass 309-100 atau dari dalam Australia/subclass 820-801). Kami PUNYA catatan lama (biaya profesional: ${ref.professionalFeeText}; DHA fee: ${ref.dhaFeeText}, SAMA untuk kedua jalur, terakhir diverifikasi ${VISA_FEES.verifiedAt || "tidak diketahui"}) TAPI SUDAH TERLALU LAMA untuk dipastikan masih berlaku — JANGAN sebutkan angka ini sebagai kepastian ke pelanggan. Sampaikan dengan jujur bahwa biayanya perlu dikonfirmasi ulang ke tim kami.`;
    }
    return `Pelanggan menanyakan biaya Partner Visa secara umum (belum menyebut jalurnya: apply dari luar negeri/subclass 309-100, atau apply dari dalam Australia/subclass 820-801). KEBETULAN biaya untuk KEDUA jalur ini SAMA PERSIS (data terverifikasi per ${VISA_FEES.verifiedAt}), jadi LANGSUNG sebutkan angkanya, TIDAK PERLU tanya balik dulu jalur mana yang dimaksud. ADA DUA jenis biaya, JANGAN DITUKAR/DICAMPUR:
1) Biaya JASA PROFESIONAL kami (mengurus visa ini secara lengkap, dibayar ke ONEderland): ${ref.professionalFeeText}.
2) Biaya RESMI PEMERINTAH (DHA fee/visa application charge, dibayar LANGSUNG ke Department of Home Affairs Australia, BUKAN ke kami): ${ref.dhaFeeText}.
Boleh disebutkan sekilas bahwa ini berlaku baik untuk Partner Visa yang diajukan dari luar Australia (subclass 309/100) maupun dari dalam Australia (subclass 820/801), karena besarannya sama. KEDUA biaya ini JUGA BEDA dari "biaya konsultasi" (kalau ada di bagian DAFTAR HARGA KONSULTASI di bawah) — itu cuma biaya untuk SESI KONSULTASI AWAL (jauh lebih kecil, A$150–A$450), BUKAN biaya urus visa lengkap. Ingatkan juga bahwa rentang biaya profesional final tergantung kompleksitas/urgensi kasus dan baru dipastikan lewat Letter of Advice setelah konsultasi dengan RMA kami — jangan menjanjikan angka pasti di ujung bawah/atas rentang.`;
  }

  for (const entry of Object.values(VISA_FEES.visas || {})) {
    const keywords = entry.keywords || [];
    if (!keywords.some((k) => lower.includes(k.toLowerCase()))) continue;

    const verifiedAt = VISA_FEES.verifiedAt ? new Date(VISA_FEES.verifiedAt) : null;
    const daysSinceVerified = verifiedAt ? Math.floor((Date.now() - verifiedAt.getTime()) / 86400000) : null;
    const isStale = daysSinceVerified === null || daysSinceVerified > VISA_FEE_STALE_AFTER_DAYS || Number.isNaN(daysSinceVerified);

    if (isStale) {
      return `Pelanggan sepertinya menanyakan biaya untuk "${entry.name}". Kami PUNYA catatan lama (biaya profesional: ${entry.professionalFeeText}; DHA fee: ${entry.dhaFeeText || "tidak ada data"}, terakhir diverifikasi ${VISA_FEES.verifiedAt || "tidak diketahui"}) TAPI SUDAH TERLALU LAMA untuk dipastikan masih berlaku (DHA biasa menaikkan fee tiap 1 Juli, dan biaya profesional bisa berubah juga) — JANGAN sebutkan angka ini sebagai kepastian ke pelanggan. Sampaikan dengan jujur bahwa biayanya perlu dikonfirmasi ulang ke tim kami.`;
    }
    return `Pelanggan sepertinya menanyakan biaya untuk "${entry.name}" (data terverifikasi per ${VISA_FEES.verifiedAt}). ADA DUA jenis biaya, JANGAN DITUKAR/DICAMPUR:
1) Biaya JASA PROFESIONAL kami (mengurus visa ini secara lengkap, dibayar ke ONEderland): ${entry.professionalFeeText}.
2) Biaya RESMI PEMERINTAH (DHA fee/visa application charge, dibayar LANGSUNG ke Department of Home Affairs Australia, BUKAN ke kami): ${entry.dhaFeeText || "tidak ada data untuk jenis visa ini — jangan mengarang, sampaikan perlu dicek ke tim kami"}.
${entry.notes ? `Catatan tambahan: ${entry.notes}` : ""}
KEDUA biaya ini JUGA BEDA dari "biaya konsultasi" (kalau ada di bagian DAFTAR HARGA KONSULTASI di bawah) — itu cuma biaya untuk SESI KONSULTASI AWAL (jauh lebih kecil, A$150–A$450), BUKAN biaya urus visa lengkap. Kalau pelanggan menanyakan "berapa biayanya" secara umum tanpa spesifik, tanyakan dulu maksudnya biaya konsultasi awal atau biaya urus visa lengkap supaya tidak salah kasih angka. Ingatkan juga bahwa rentang biaya profesional final tergantung kompleksitas/urgensi kasus dan baru dipastikan lewat Letter of Advice setelah konsultasi dengan RMA kami — jangan menjanjikan angka pasti di ujung bawah/atas rentang.`;
  }

  const dhaFeeTerms = [
    "dha fee", "dha", "visa application charge", "biaya dha",
    "biaya pemerintah", "biaya resmi pemerintah", "biaya resmi imigrasi",
    "government fee", "biaya negara", "biaya application charge",
  ];
  const isAmbiguousDhaFeeQuery = dhaFeeTerms.some((k) => lower.includes(k));
  if (isAmbiguousDhaFeeQuery) {
    return `Pelanggan menyebut DHA fee / biaya resmi pemerintah, TAPI dari pesan ini belum jelas visa JENIS APA yang dimaksud (tidak cocok dengan jenis visa manapun yang kita punya datanya). JANGAN langsung bilang "tidak ada data" atau mengarahkan ke Home Affairs — kita SEBENARNYA PUNYA data DHA fee untuk banyak jenis visa, cuma belum tahu yang mana yang dimaksud pelanggan. TANYAKAN BALIK SECARA SINGKAT dulu (satu kalimat saja) jenis visa apa yang dimaksud pelanggan (mis. "boleh tahu ini untuk jenis visa apa ya kak, supaya saya bisa kasih info DHA fee yang tepat?") SEBELUM memberi angka apapun. Setelah pelanggan menjawab jenis visanya di pesan berikutnya, baru berikan biaya profesional & DHA fee yang sesuai (JANGAN DITUKAR/DICAMPUR dengan biaya konsultasi awal yang jauh lebih kecil).`;
  }

  return null;
}

const RMA_ALIASES = {
  "Flavia McDonald": ["flavia", "mcdonald"],
  "Abrar Ali Khan Mohammed": ["abrar"],
  "Nicholas Kish": ["nicholas", "nick kish", " kish"],
  "Berta Mikhael": ["berta", "mikhael"],
  "Indah Melindasari": ["indah", "melindasari"],
};

function detectMentionedRma(userMessage) {
  const lower = ` ${userMessage.toLowerCase()} `;
  for (const [name, aliases] of Object.entries(RMA_ALIASES)) {
    if (aliases.some((alias) => lower.includes(alias))) return name;
  }
  return null;
}

function formatBookingLinkForPrompt(situationKey, mentionedRma) {
  const typeKey = situationKey || "general";
  if (mentionedRma) {
    const linksForRma = CONSULTATION_LINKS.byRma[mentionedRma] || {};
    const link = linksForRma[typeKey];
    if (link) {
      return `Pelanggan sudah menyebutkan RMA spesifik: ${mentionedRma}. Berikan link booking INI (khusus ${mentionedRma}, jenis "${
        CONSULTATION_FEES.consultationTypes.find((t) => t.key === typeKey)?.name
      }"): ${link}`;
    }
    const fallbackLink = CONSULTATION_LINKS.noSpecificRma[typeKey];
    return `Pelanggan menyebutkan RMA spesifik (${mentionedRma}), TAPI ${mentionedRma} TIDAK MELAYANI jenis konsultasi "${
      CONSULTATION_FEES.consultationTypes.find((t) => t.key === typeKey)?.name
    }" (bukan data yang belum lengkap — ${mentionedRma} memang tidak menangani jenis ini). Sampaikan ini dengan JUJUR dan ramah ke pelanggan (mis. "untuk jenis konsultasi ini, ${mentionedRma} belum bisa membantu ya, tapi RMA kami yang lain bisa"), JANGAN mengarang bahwa ${mentionedRma} bisa menangani jenis ini. Tawarkan RMA lain yang menangani jenis ini (lihat DAFTAR HARGA KONSULTASI di bawah untuk tahu RMA mana saja yang punya harga untuk jenis ini — kalau RMA-nya tidak muncul di daftar harga untuk jenis ini, berarti dia juga tidak menangani), dan berikan link booking umum ini supaya pelanggan bisa pilih RMA yang tersedia untuk jenis ini: ${fallbackLink}`;
  }
  const link = CONSULTATION_LINKS.noSpecificRma[typeKey];
  return `Pelanggan BELUM menyebutkan RMA spesifik DAN tidak ada data jadwal RMA real-time yang bisa dipakai untuk balasan ini (Acuity tidak terkonfigurasi/gagal diambil) -- SEBAGAI SATU-SATUNYA PENGECUALIAN, berikan link booking umum ini (tidak terkunci ke satu RMA tertentu, jenis "${
    CONSULTATION_FEES.consultationTypes.find((t) => t.key === typeKey)?.name
  }"): ${link}`;
}

export function formatRmaSpecificLinksForPrompt(situationKey, availability) {
  const typeKey = situationKey || "general";
  const typeName = CONSULTATION_FEES.consultationTypes.find((t) => t.key === typeKey)?.name;
  const entries = (availability || [])
    .filter((r) => !r.error)
    .map((r) => {
      const link = CONSULTATION_LINKS.byRma[r.name]?.[typeKey];
      if (!link) return null;
      return `- ${r.name}${
        r.nextSlot ? ` (jadwal terdekat: ${r.nextSlot})` : " (belum ada jadwal kosong terdekat yang terbaca, tapi tetap bisa dihubungi untuk booking)"
      } -> link booking KHUSUS RMA ini: ${link}`;
    })
    .filter(Boolean);
  if (!entries.length) return null;
  return `Pelanggan BELUM menyebutkan RMA spesifik, TAPI dia sudah eligible/cocok untuk ditawarkan konsultasi sekarang. JANGAN berikan link booking umum/generik ("Our Migration Agent") sama sekali untuk kasus ini -- langsung sarankan 2-3 RMA dari daftar di bawah (pilih yang jadwalnya paling dekat/terbaca) untuk jenis konsultasi "${typeName}", dan PASANGKAN tiap nama RMA yang kamu sebutkan dengan link booking KHUSUS miliknya sendiri persis seperti di bawah ini (jangan tertukar antar RMA, jangan pakai link lain):\n${entries.join(
    "\n"
  )}`;
}

const GENERIC_BOOKING_LINK_RE =
  /\*?(https?:\/\/[^\s*)]*(?:jadwalkan-konsultasi-visa|Our%20Migration%20Agent)[^\s*)]*)\*?/gi;

export function containsGenericBookingLink(text) {
  GENERIC_BOOKING_LINK_RE.lastIndex = 0;
  return GENERIC_BOOKING_LINK_RE.test(text || "");
}

export function buildRmaSpecificLinksBlock(situationKey, availability, max = 3) {
  const typeKey = situationKey || "general";
  const rows = (availability || [])
    .filter((r) => !r.error)
    .map((r) => ({ r, link: CONSULTATION_LINKS.byRma[r.name]?.[typeKey] }))
    .filter((x) => x.link);
  if (!rows.length) return null;
  rows.sort((a, b) => Number(Boolean(b.r.nextSlot)) - Number(Boolean(a.r.nextSlot)));
  return rows
    .slice(0, max)
    .map(({ r, link }) => `- *${r.name}*${r.nextSlot ? ` (jadwal terdekat: ${r.nextSlot})` : ""}: ${link}`)
    .join("\n");
}

export function replaceGenericBookingLinks(text, rmaLinksBlock) {
  let replaced = false;
  GENERIC_BOOKING_LINK_RE.lastIndex = 0;
  const out = text.replace(GENERIC_BOOKING_LINK_RE, () => {
    if (replaced) return "";
    replaced = true;
    return `\n${rmaLinksBlock}\n`;
  });
  return out.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

const MODEL = process.env.CLAUDE_MODEL || "claude-haiku-4-5-20251001";
const BUSINESS_NAME = process.env.BUSINESS_NAME || "kami";
const FALLBACK_MESSAGE =
  process.env.FALLBACK_MESSAGE ||
  "Maaf, untuk pertanyaan ini saya belum punya informasinya. Tim kami akan segera membantu Anda secara langsung.";

const CONSULTATION_FALLBACK_URL =
  process.env.CONSULTATION_FALLBACK_URL || "https://onederland.com.au/id/jadwalkan-konsultasi-visa/";

const COMPANY_CREDIBILITY = `${BUSINESS_NAME} sudah beroperasi sejak tahun 2009 (15+ tahun pengalaman di bidang migrasi/visa Australia), sudah membantu banyak klien mendapatkan visa yang mereka inginkan, termasuk berpengalaman menangani kasus-kasus yang rumit/kompleks, dan pernah berhasil membantu klien yang visanya sempat DITOLAK (refused) untuk akhirnya GRANTED lewat penanganan ulang yang tepat oleh RMA (Registered Migration Agent) kami.`;

const CONSULTATION_KEYWORDS = [
  "konsul",
  "konsultasi",
  "consultation",
  "booking",
  "book jadwal",
  "atur jadwal",
  "jadwal konsultasi",
  "appointment",
  "temu janji",
  "janji temu",
  "mau daftar",
  "mau tanya visa",
  "slot kosong",
  "slot",
  "jadwal",
  "kosong",
  "available",
  "availability",
  "ketersediaan",
  "tersedia",
  "kapan bisa",
  "kapan ada waktu",
  "kapan kosong",
  "hari apa",
  "tanggal berapa",
  "jam berapa",
  "reschedule",
  "jadwal ulang",
];

function detectConsultationIntent(userMessage) {
  const lower = userMessage.toLowerCase();
  return CONSULTATION_KEYWORDS.some((k) => matchesKeywordWithMinorTypos(lower, k));
}

// Fuzzy match whole words in fixed business keywords. We allow one missing,
// extra, or substituted character in words of at least five characters;
// short visa codes and short words stay exact to avoid false positives.
function editDistanceAtMostOne(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else {
      i++;
      j++;
    }
  }
  if (i < a.length || j < b.length) edits++;
  return edits <= 1;
}

function matchesKeywordWithMinorTypos(text, keyword) {
  if (text.includes(keyword)) return true;
  const expected = keyword.toLowerCase().match(/[a-z0-9]+/g) || [];
  const actual = text.toLowerCase().match(/[a-z0-9]+/g) || [];
  if (!expected.length || expected.length > actual.length) return false;

  for (let start = 0; start <= actual.length - expected.length; start++) {
    const matches = expected.every((word, offset) => {
      const candidate = actual[start + offset];
      return word === candidate ||
        (word.length >= 5 && candidate.length >= 5 && editDistanceAtMostOne(word, candidate));
    });
    if (matches) return true;
  }
  return false;
}

function removeGeneratedAssessmentQuestion(text) {
  const questionIndex = String(text || "").search(/[?ï¼Ÿ]/);
  if (questionIndex < 0) return String(text || "").trim();
  const paragraphStart = String(text).lastIndexOf("\n\n", questionIndex);
  if (paragraphStart >= 0) return String(text).slice(0, paragraphStart).trim();
  const beforeQuestion = String(text).slice(0, questionIndex);
  const sentenceEnd = Math.max(beforeQuestion.lastIndexOf(". "), beforeQuestion.lastIndexOf("! "));
  return sentenceEnd >= 0 ? beforeQuestion.slice(0, sentenceEnd + 1).trim() : "";
}

function enforceCvPdfOnly(text) {
  return String(text || "").replace(/[^.!?\n]*\b(?:CV|resume)\b[^.!?\n]*/gi, (segment) =>
    segment
      .replace(/\bPDF\s*(?:\/|atau|or)\s*(?:Microsoft\s+)?Word\b/gi, "PDF")
      .replace(/\bWord\s*(?:\/|atau|or)\s*PDF\b/gi, "PDF")
      .replace(/\b(?:dalam|in) format Word\b/gi, (phrase) => phrase.toLowerCase().startsWith("dalam") ? "dalam format PDF" : "in PDF format")
      .replace(/\bWord format\b/gi, "PDF format")
  );
}

const ASSESSMENT_CHECKLISTS = JSON.parse(
  fs.readFileSync(path.join(__dirname, "../data/assessment-checklists.json"), "utf-8")
);

const WORKING_VISA_SOP = ASSESSMENT_CHECKLISTS.workingVisaSop || null;

export function detectVisaCategory(userMessage) {
  const lower = normalizeMessageForUnderstanding(userMessage).toLowerCase();
  for (const [key, category] of Object.entries(ASSESSMENT_CHECKLISTS.categories || {})) {
    const keywords = category.keywords || [];
    if (
      keywords.some((keyword) => {
        const normalizedKeyword = keyword.toLowerCase();
        if (/^[a-z0-9]{1,3}$/.test(normalizedKeyword)) {
          return new RegExp(`(?:^|[^a-z0-9])${normalizedKeyword}(?:$|[^a-z0-9])`).test(lower);
        }
        return matchesKeywordWithMinorTypos(lower, normalizedKeyword);
      })
    ) {
      return key;
    }
  }
  return null;
}

export function detectVisaCategoryFromHistory(history) {
  const recentUserTexts = (history || [])
    .filter((m) => m.role === "user")
    .slice(-8)
    .map((m) => m.content)
    .join(" ");
  return recentUserTexts ? detectVisaCategory(recentUserTexts) : null;
}

export function detectVisaCategoryFromFullConversation(jid) {
  if (!jid) return null;
  try {
    const { messages } = getFullConversationForLead(jid);
    for (let i = (messages || []).length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.role !== "user") continue;
      const found = detectVisaCategory(m.content || "");
      if (found) return found;
    }
  } catch {
    // non-kritikal
  }
  return null;
}

const COMPLEX_CASE_KEYWORDS = [
  "refusal",
  "refused",
  "ditolak",
  "penolakan",
  "overstay",
  "cancellation",
  "cancelled",
  "dibatalkan",
  "ban",
  "exclusion",
  "section 48",
  "s48",
  "schedule 3",
  "pic 4020",
  "banding",
  "tribunal",
  "art",
  "aat",
  "ministerial intervention",
  "sengketa",
  "masalah hukum",
  "kasus rumit",
  "kasus kompleks",
  "visa saya sudah expired",
  "visa saya sudah kedaluwarsa",
  "visa saya sudah habis masa berlaku",
  "visa saya sudah tidak berlaku",
  "my visa has expired",
  "my visa expired",
  "saya unlawful di australia",
  "i am unlawful in australia",
  "saya harus keluar australia",
  "saya diminta keluar australia",
  "surat deportasi",
  "removal notice",
  "deportation notice",
  "ditahan imigrasi",
  "tahanan imigrasi",
  "immigration detention",
  "no further stay",
  "kondisi 8503",
  "condition 8503",
  "melanggar kondisi visa",
  "melanggar syarat visa",
  "breached my visa conditions",
  "breached a visa condition",
  "bekerja tanpa izin",
  "worked without permission",
  "criminal charge",
  "didakwa pidana",
  "gagal character test",
  "failed the character test",
  "informasi palsu di aplikasi visa",
  "dokumen palsu untuk visa",
  "false information in my visa application",
  "fake documents in my visa application",
  "pasangan saya menarik sponsor visa",
  "pasangan saya menarik sponsorship",
  "my partner withdrew sponsorship",
  "hubungan saya berakhir saat visa partner",
  "my relationship ended while my partner visa",
  "kekerasan dalam rumah tangga dan visa",
  "family violence and my visa",
  "bridging visa saya sudah expired",
  "bridging visa saya ditolak",
  "my bridging visa expired",
  "my bridging visa was refused",
  "bridging visa saya tidak berlaku",
  "bicara dengan case manager",
  "hubungi case manager",
  "minta case manager",
  "bicara dengan konsultan",
  "hubungi konsultan",
  "bicara dengan manusia",
  "minta konsultan",
  "admin manusia",
];

const NEGATED_COMPLEX_KEYWORD_PREFIX =
  /(?:\b(?:tidak|belum)\s+(?:(?:pernah|ada)\s+)?(?:mengalami\s+)?|\b(?:never(?:\s+(?:been|had|experienced))?|(?:i|we|you|they|he|she|it)\s+(?:have|has|had)\s+never(?:\s+(?:been|had|experienced))?|no\s+(?:(?:previous|prior|visa|history\s+of)\s+)*))\s*$/i;

function hasUnnegatedComplexKeyword(text, keyword) {
  const escapedKeyword = keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = /^[a-z0-9]{1,3}$/i.test(keyword)
    ? new RegExp(`(?:^|[^a-z0-9])${escapedKeyword}(?=$|[^a-z0-9])`, "gi")
    : new RegExp(escapedKeyword, "gi");
  let match;
  while ((match = pattern.exec(text))) {
    const precedingText = text.slice(Math.max(0, match.index - 60), match.index);
    if (!NEGATED_COMPLEX_KEYWORD_PREFIX.test(precedingText)) return true;
    if (!match[0].length) pattern.lastIndex += 1;
  }
  return false;
}

const ASSESSMENT_RISK_KEYWORDS = {
  visa_refusal: ["refusal", "refused", "ditolak", "penolakan"],
  visa_cancellation: ["cancellation", "cancelled", "dibatalkan"],
  overstay: ["overstay"],
  breach_of_visa_conditions: [
    "melanggar kondisi visa",
    "melanggar syarat visa",
    "breached my visa conditions",
    "breached a visa condition",
    "bekerja tanpa izin",
    "worked without permission",
  ],
  character_issue: [
    "criminal charge",
    "didakwa pidana",
    "gagal character test",
    "failed the character test",
  ],
};

function isExplicitNo(value) {
  return /^(?:tidak|belum|no|never|n\/a|tidak berlaku|not applicable)\b/i.test(String(value || "").trim());
}

function isExplicitYes(value) {
  return /^(?:ya|yes)\b/i.test(String(value || "").trim());
}

const IMMIGRATION_SCOPE_PATTERN =
  /\b(?:visa|immigration|immigrant|imigrasi|imigran|migrasi|migration|registered migration agent|migration consultant|konsultan visa|konsultan imigrasi|visa consultant|case manager|subclass|home affairs|dha|sponsor(?:ship)? visa|partner visa|student visa|visitor visa|bridging visa|skilled migration|employer sponsored|working holiday|work (?:and|dan) holiday|kerja dan liburan)\b/i;
const SERVICE_SCOPE_PATTERN =
  /\b(?:cv|resume|onederland|rma|registered migration agent|konsul(?:tasi|tan)?|consultation|booking|book|appointment|jadwal|biaya konsultasi|consultation fee|layanan kami|jasa kami|jasa visa|our services|your services|services do you offer|what services|visa services)\b/i;
const OUT_OF_SCOPE_TOPIC_PATTERN =
  /\b(?:flight|airfare|hotel|accommodation|pesawat|tiket pesawat|booking hotel|hotel booking|pesan tiket|pemesanan tiket|pemesanan hotel|ticket booking|(?:book|booking|reserve|purchase|buy|pesan).{0,30}\b(?:tickets?|tiket)\b|lowongan kerja|cari kerja|mencari kerja|mencari pekerjaan|cari lowongan|looking for jobs?|job vacancy|job search|recruitment|rekrutmen|tax(?:ation)?|tax advice|tax return|pajak|lawyer|attorney|pengacara|legal|law\b|hukum|contract|court|lawsuit|civil dispute|programming|coding|software development|technical support|marketing|sales|commercial|website development|business plan|curhat|obrolan umum|small talk|my favorite|what do you think about me|how are you|how.s your day|what.s up)\b/i;
const SIMPLE_GREETING_PATTERN =
  /^(?:(?:halo|hai|hi|hello|good morning|good afternoon|good evening|selamat (?:pagi|siang|sore|malam)|assalamualaikum|makasih|terima kasih|thanks|thank you|oke|ok|sip|iya|ya|apa kabar(?:nya)?)(?:\s+(?:kak|ya|nih))?[\s!.,]*)+$/i;
const FOLLOW_UP_PATTERN =
  /\b(?:it|that|this|they|them|those|these|how much|how long|what about|and|also|berapa|biayanya|syaratnya|prosesnya|terus|kalau|bagaimana|jadi|selanjutnya)\b/i;

export function isOutOfScopeRequest(userMessage = "", history = []) {
  const message = normalizeMessageForUnderstanding(userMessage, history).trim();
  if (!message || SIMPLE_GREETING_PATTERN.test(message)) return false;
  const recentHistory = (history || []).slice(-6);
  const lastHistoryEntry = recentHistory[recentHistory.length - 1];
  const assistantAskedFollowUp =
    lastHistoryEntry?.role === "assistant" && /[?？]/.test(lastHistoryEntry.content || "");
  const assistantAskedAboutVisaOrTravel =
    assistantAskedFollowUp &&
    /\b(?:visa|subclass|work(?:ing)? (?:and|dan) holiday|holiday|liburan|bekerja|wisata|perjalanan)\b/i.test(
      lastHistoryEntry.content || "",
    );
    const isAnswerToAssistantQuestion =
      assistantAskedFollowUp && message.split(/\s+/).filter(Boolean).length <= 40;
  if (
    OUT_OF_SCOPE_TOPIC_PATTERN.test(message) &&
    !IMMIGRATION_SCOPE_PATTERN.test(message) &&
    !assistantAskedAboutVisaOrTravel
  ) {
    return true;
  }
  // Short answers to the assistant's question (including assessment answers)
  // remain in context even when recent user messages omit visa keywords.
  if (isAnswerToAssistantQuestion) return false;
  if (
    IMMIGRATION_SCOPE_PATTERN.test(message) ||
    SERVICE_SCOPE_PATTERN.test(message) ||
    (AUSTRALIA_TRAVEL_INTENT_PATTERN.test(message) && AUSTRALIA_DESTINATION_PATTERN.test(message))
  ) {
    return false;
  }

  const previousUserServiceContext = recentHistory.some(
    (entry) =>
      entry.role === "user" &&
      (IMMIGRATION_SCOPE_PATTERN.test(entry.content || "") ||
        SERVICE_SCOPE_PATTERN.test(entry.content || ""))
  );
  const previousServiceContext = previousUserServiceContext || assistantAskedAboutVisaOrTravel;
  const isContextualFollowUp = FOLLOW_UP_PATTERN.test(message) || assistantAskedFollowUp;

  return !(previousServiceContext && isContextualFollowUp);
}

/**
 * Deteksi apakah kasus pelanggan terlalu rumit sehingga perlu di-open ticket
 * dan dialihkan ke case manager.
 */
export function detectComplexCase(
  userMessage = "",
  { history = [], assessmentAnswers = {}, fallbackCount = 0 } = {},
) {
  const previousClientMessages = (history || [])
    .filter((entry) => entry?.role === "user")
    .map((entry) => String(entry.content || ""));
  let lower = [...previousClientMessages, String(userMessage || "")].join("\n").toLowerCase();

  for (const [field, keywords] of Object.entries(ASSESSMENT_RISK_KEYWORDS)) {
    const answer = assessmentAnswers?.[field];
    if (isExplicitYes(answer)) {
      return { isComplex: true, reason: `ASSESSMENT_RISK:${field}` };
    }
    if (isExplicitNo(answer) && !keywords.some((keyword) => hasUnnegatedComplexKeyword(String(userMessage || "").toLowerCase(), keyword))) {
      for (const keyword of keywords) {
        const escapedKeyword = keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        lower = lower.replace(new RegExp(escapedKeyword, "gi"), " ");
      }
    }
  }

  const matchedKeyword = COMPLEX_CASE_KEYWORDS.find((kw) => hasUnnegatedComplexKeyword(lower, kw));
  if (matchedKeyword) {
    return {
      isComplex: true,
      reason: `KEYWORD_COMPLEX:${matchedKeyword}`,
    };
  }

  if (fallbackCount >= 2) {
    return {
      isComplex: true,
      reason: "REPEATED_FALLBACK",
    };
  }

  return { isComplex: false, reason: null };
}

export function buildShortCaseSummary(currentMessage = "", visaCategoryLabel = null, history = []) {
  const header = visaCategoryLabel ? `[Kategori: ${visaCategoryLabel}] ` : "";
  const recentConversation = [
    ...(history || []).slice(-10),
    { role: "user", content: currentMessage },
  ]
    .filter((entry) => entry?.role === "user" || entry?.role === "assistant")
    .map((entry) => `${entry.role === "user" ? "Klien" : "Bot"}: ${String(entry.content || "").trim()}`)
    .filter((entry) => !entry.endsWith(": "))
    .join("\n");
  return `${header}${recentConversation}`.slice(0, 1500);
}

function formatAssessmentChecklistForPrompt(categoryKey, hasStrongerIntent, gateStatus) {
  const category = ASSESSMENT_CHECKLISTS.categories?.[categoryKey];
  if (!category) return null;

  const checklistLines = category.checklist.map((item) => `- ${item}`).join("\n");

  const baseInstruction = `Pelanggan sepertinya membahas jenis visa "${category.name}". CV wajib diminta dalam format PDF. Dokumen pendukung boleh dikirim dalam format PDF, Word, JPG, JPEG, atau PNG. SEBELUM menyimpulkan eligibility pelanggan atau menawarkan konsultasi, lakukan INITIAL ASSESSMENT dengan form ringkas berisi semua pertanyaan yang masih belum terjawab dan relevan untuk kategori/subjenis visa ini:
${checklistLines}

CARA MENGGALI INFO INI (WAJIB dipatuhi):
- Cek dulu riwayat percakapan sebelumnya (kalau ada) — kalau beberapa poin di atas sudah pernah disampaikan/ditanyakan, JANGAN tanya ulang, lanjutkan dari yang belum diketahui saja.
- Tampilkan semua pertanyaan assessment yang masih belum terjawab sekaligus dalam satu form bernomor. Kelompokkan yang sejenis, gunakan bahasa singkat dan ramah, dan izinkan jawaban dalam satu pesan dengan N/A jika tidak berlaku.
- Untuk Family Visa, pastikan subtype visa diketahui lebih dulu; setelah itu gunakan hanya pertanyaan yang relevan dengan subtype tersebut.
- JANGAN menyimpulkan pelanggan "pasti eligible" atau "pasti tidak eligible" untuk visa ini — itu keputusan yang cuma boleh dipastikan RMA lewat konsultasi penuh. Kamu cuma boleh kasih gambaran umum/informasi tingkat tinggi.
- Kalau pelanggan sudah cerita cukup banyak (sebagian besar poin di atas sudah terjawab), BARU secara natural tawarkan langkah selanjutnya (konsultasi dengan RMA) — bukan di pesan pertama begitu jenis visa disebut.
- Kalau ada tanda kasus ini urgent/time-sensitive (visa akan/sudah expired, ada tenggat waktu dekat, dst), tetap lakukan pendalaman assessment secukupnya dulu SEBELUM merekomendasikan konsultasi segera — jangan skip assessment sama sekali walau urgent.${
    category.notes ? `\nCatatan tambahan untuk kategori ini: ${category.notes}` : ""
  }`;

  const cvEmailGate = category.requiresCvAndEmail
    ? gateStatus?.blocked
      ? `\n\n⚠️ SYARAT WAJIB KHUSUS kategori ini BELUM terpenuhi (dihitung otomatis oleh sistem, bukan tebakan): email pelanggan ${
          gateStatus.hasEmail ? "SUDAH ada" : "BELUM ada"
        }, CV pelanggan ${
          gateStatus.hasCv ? "SUDAH diterima" : "BELUM diterima"
        }. Karena belum lengkap, kamu SENGAJA TIDAK diberi data link booking/jadwal RMA untuk balasan ini (walau ada instruksi terkait di bagian lain di bawah, abaikan itu) — jadi JANGAN janjikan atau sebut link booking apapun, kamu memang tidak punya link yang valid untuk dikasih. Cukup minta secara hangat & natural HANYA bagian yang masih kurang (${
          !gateStatus.hasEmail && !gateStatus.hasCv
            ? "email ATAU CV — sebut satu dulu, jangan menuntut dua-duanya sekaligus dalam satu kalimat kaku seperti formulir"
            : !gateStatus.hasEmail
              ? "alamat EMAIL-nya (CV-nya sendiri sudah kami terima, terima kasih)"
              : "file CV-nya dalam format PDF (email-nya sudah tercatat, terima kasih)"
        }). Nomor WhatsApp TIDAK PERLU ditanya sama sekali (sudah otomatis diketahui dari kontak WhatsApp).`
      : `\n\n✅ SYARAT WAJIB email+CV untuk kategori ini SUDAH terpenuhi (email & CV pelanggan sudah tercatat sistem) — konsultasi/link booking BOLEH ditawarkan secara natural seperti biasa kalau memang relevan/pelanggan sudah cukup terbuka menurut assessment di atas.`
    : "";

  if (hasStrongerIntent) {
    return `${baseInstruction}\n\nCatatan: pelanggan ini SUDAH menunjukkan minat eksplisit untuk konsultasi/booking (atau situasinya sudah cocok dengan salah satu jenis konsultasi kami), jadi informasi jadwal/link booking BOLEH tetap diberikan (lihat instruksi LINK BOOKING/JADWAL RMA di bagian lain kalau ada) — TAPI usahakan tetap gali beberapa poin assessment di atas yang belum terjawab secara natural, entah sebelum atau sesudah info booking, jangan diabaikan sama sekali.${cvEmailGate}`;
  }

  return `${baseInstruction}\n\nCatatan: pelanggan ini BELUM eksplisit minta konsultasi/booking — jadi JANGAN proaktif menawarkan link booking/jadwal RMA di balasan ini (kalaupun ditanya sekilas soal biaya, boleh dijawab kalau datanya ada, tapi bukan link booking). Fokus dulu ke menggali info assessment di atas dengan hangat dan natural.${cvEmailGate}`;
}

export function buildInitialAssessmentMessage({ opening, lang, name, hasEmail, hasCv, question }) {
  const sop = WORKING_VISA_SOP || {};
  const en = lang === "en";
  const generalInfo = (en ? sop.generalInfoTemplateEn : sop.generalInfoTemplateId) || "";
  const firstName = String(name || "").trim().split(/\s+/)[0];
  const intro =
    (opening && opening.trim()) ||
    (en
      ? `Hi${firstName ? ` ${firstName}` : ""}, thank you for contacting ${BUSINESS_NAME}! 😊`
      : `Halo${firstName ? ` ${firstName}` : ""}, terima kasih sudah menghubungi ${BUSINESS_NAME}! 😊`);
  const askLine = question || "";
  const wants = [];
  if (!hasCv) {
    wants.push(en ? "your latest CV or resume in PDF format" : "CV atau resume terbaru dalam format PDF");
  }
  if (!hasEmail) wants.push(en ? "your active email address" : "alamat email yang aktif");
  const closing = wants.length
    ? en
      ? `After that, please also send ${wants.join(" and ")} here. Your CV must be in PDF format. Supporting documents (passport, degree certificate, English test result, work references) can be PDF, Word, JPG, JPEG, or PNG. 🙏`
      : `Setelah itu, mohon kirimkan juga ${wants.join(" dan ")} di chat ini, CV wajib dalam format PDF. Dokumen pendukung (paspor, ijazah, hasil tes Bahasa Inggris, referensi kerja) boleh dalam format PDF, Word, JPG, JPEG, atau PNG. 🙏`
    : en
      ? "Thank you, we already have your CV and email. Please complete the assessment form below so we can review your profile efficiently. 🙏"
      : "Terima kasih, CV dan email kakak sudah kami terima. Mohon isi form assessment di bawah ini agar kami bisa meninjau profil Anda dengan lebih efisien. 🙏";
  return [intro, generalInfo, askLine, closing].filter(Boolean).join("\n\n");
}

export function formatWorkingVisaSopForPrompt(assessmentAsked, hasCv) {
  if (!WORKING_VISA_SOP) return null;

  const mustNotList = WORKING_VISA_SOP.csMustNotDo.map((d) => `- ${d}`).join("\n");
  const forbiddenWordingList = WORKING_VISA_SOP.forbiddenWording.join(" / ");
  const wordingAlternativesList = WORKING_VISA_SOP.wordingAlternatives.map((w) => `- "${w}"`).join("\n");

  const alwaysOnRules = `ATURAN SOP TIM GSM/WORKING VISA TEAM (WAJIB dipatuhi untuk kategori visa kerja ini, berlaku di SEMUA tahap percakapan):
Hal yang TIDAK BOLEH kamu lakukan:
${mustNotList}

Kata/frasa yang DILARANG KERAS dipakai (jangan pernah menulis ini ke pelanggan dalam bentuk apapun, termasuk terjemahannya): ${forbiddenWordingList}.
Kalau mau menyampaikan bahwa profil pelanggan sepertinya belum memenuhi kriteria umum, pakai wording seperti ini sebagai gantinya (final assessment TETAP di tangan RMA, jangan pernah menyimpulkan "pasti tidak bisa"):
${wordingAlternativesList}`;

  if (!assessmentAsked) {
    return `${alwaysOnRules}

⚠️ PENTING untuk balasan KALI INI: tulis HANYA pembuka singkat 1 sampai 2 kalimat. Sapa pelanggan dengan hangat (sebut namanya kalau ada) dan tanggapi singkat isi pesannya (kalau dia bertanya hal spesifik, jawab singkat saja tanpa menyimpulkan eligibility). JANGAN menulis pertanyaan apa pun, JANGAN menulis daftar persyaratan, JANGAN meminta CV/dokumen/email, dan JANGAN menyinggung konsultasi/booking. Sistem akan OTOMATIS menambahkan info persyaratan umum, pertanyaan initial assessment, dan permintaan CV & email tepat setelah pembukamu.`;
  }

  if (!hasCv) {
    return `${alwaysOnRules}

⚠️ Initial assessment UNTUK KATEGORI INI sudah pernah ditampilkan ke pelanggan ini sebelumnya (cek riwayat chat untuk tahu apa yang sudah terjawab, JANGAN tanya ulang dari nol), TAPI CV/resume dari pelanggan BELUM diterima sistem. Kamu SENGAJA TIDAK diberi data link booking/jadwal RMA untuk balasan ini -- JANGAN menyinggung konsultasi/booking/jadwal sama sekali. Kalau pelanggan sudah menjawab sebagian/semua pertanyaan assessment lewat teks, boleh direspons dengan hangat, TAPI tetap ingatkan secara natural bahwa CV/resume-nya (plus dokumen lain yang relevan) masih dibutuhkan sebelum bisa lanjut ke langkah berikutnya.`;
  }

  return `${alwaysOnRules}

✅ Initial assessment & CV untuk kategori ini sudah terpenuhi (sudah pernah ditampilkan & CV sudah diterima sistem) -- ikuti instruksi INITIAL ASSESSMENT di bagian lain untuk menentukan apakah sudah saatnya menawarkan konsultasi secara natural (Path A/B dari SOP: baru tawarkan konsultasi kalau informasi sudah cukup, client terlihat punya potential pathway, atau situasinya memang kompleks/onshore dan butuh advice lanjut). SEBELUM benar-benar menawarkan konsultasi, cek dulu bagian "STATUS DOKUMEN" di bawah (kalau ada) -- kalau masih ada dokumen WAJIB yang kurang, ingatkan itu dulu secara natural, boleh bersamaan dengan menyebut konsultasi (mis. "begitu dokumen X sudah masuk, kita bisa atur konsultasinya ya") daripada menahan diri total.`;
}

const REQUIRED_TRACKABLE_DOCS = [
  { type: "passport", label: "Paspor" },
  { type: "cv", label: "CV/Resume" },
  { type: "ijazah-sertifikat", label: "Ijazah/Sertifikat pendidikan" },
];
const OPTIONAL_TRACKABLE_DOCS = [
  { type: "surat-referensi", label: "Referensi kerja" },
  { type: "dokumen-visa", label: "Visa grant/refusal letter Australia (kalau pernah pegang visa Australia sebelumnya)" },
];

export function formatMissingDocumentsForPrompt(uploadedTypes) {
  const uploaded = new Set(uploadedTypes || []);
  const missingRequired = REQUIRED_TRACKABLE_DOCS.filter((d) => !uploaded.has(d.type));
  const missingOptional = OPTIONAL_TRACKABLE_DOCS.filter((d) => !uploaded.has(d.type));

  if (!missingRequired.length && !missingOptional.length) {
    return `Dokumen utama yang bisa dilacak sistem (Paspor, CV, Ijazah/Sertifikat, Referensi kerja, Visa grant/refusal letter) SUDAH semua diterima dari pelanggan ini -- boleh ditawarkan konsultasi kalau memang sudah pas momennya (lihat instruksi lain). Dokumen pendukung lain (skill assessment, sertifikat bahasa Inggris) silakan tanyakan sekilas kalau relevan dan pelanggan belum pernah menyebutkannya -- sistem belum bisa melacak jenis dokumen ini secara otomatis, jadi jangan klaim "sudah lengkap semua" untuk jenis ini.`;
  }

  const lines = [];
  if (missingRequired.length) {
    lines.push(
      `⚠️ Dokumen WAJIB berikut BELUM terdeteksi diterima dari pelanggan ini (dihitung otomatis dari file yang sudah diupload -- kalau memang belum pernah dikirim, ini akurat): ${missingRequired
        .map((d) => d.label)
        .join(", ")}. CV wajib PDF; dokumen pendukung boleh PDF, Word, JPG, JPEG, atau PNG. SEBELUM benar-benar menawarkan/mengarahkan ke konsultasi, ingatkan secara natural & hangat bahwa dokumen ini masih dibutuhkan (BUKAN seperti daftar formulir kaku) -- boleh sebutkan satu-dua dulu di satu balasan, tidak harus sekaligus semua. Kalau pelanggan BARU SAJA mengirim salah satu dokumen ini di pesan/file ini juga, JANGAN minta lagi dokumen itu (sebutkan sisanya saja yang masih kurang).`
    );
  }
  if (missingOptional.length) {
    lines.push(
      `Dokumen TAMBAHAN berikut (kalau relevan/sudah ada) belum terdeteksi diterima: ${missingOptional
        .map((d) => d.label)
        .join(", ")}. Dokumen pendukung boleh PDF, Word, JPG, JPEG, atau PNG. Ini TIDAK wajib dan TIDAK menghalangi proses/konsultasi -- cukup disebutkan sekilas kalau momennya pas, jangan mendesak atau dijadikan syarat.`
    );
  }
  return lines.join("\n\n");
}

export function containsForbiddenEligibilityWording(text) {
  if (!WORKING_VISA_SOP) return false;
  const lower = text.toLowerCase();
  return WORKING_VISA_SOP.forbiddenWording.some((phrase) => lower.includes(phrase.toLowerCase()));
}

function formatCvScreeningForPrompt(result) {
  if (!result) return null;
  const categoryName =
    ASSESSMENT_CHECKLISTS.categories?.[result.category]?.name || result.category;

  if (result.eligible) {
    return `Pelanggan baru saja mengirim file CV lewat WhatsApp untuk kategori "${categoryName}". Hasil SARINGAN AWAL OTOMATIS (bukan keputusan final RMA): profilnya TERLIHAT MENJANJIKAN/sesuai kriteria umum (confidence: ${result.confidence}). Alasan internal (JANGAN disalin mentah ke pelanggan, cuma untuk konteksmu): ${result.reasoning}

Sampaikan ke pelanggan dengan hangat bahwa CV-nya sudah diterima dan sekilas terlihat cukup menjanjikan, lalu tawarkan secara natural untuk lanjut konsultasi dengan RMA kami supaya bisa dievaluasi lebih detail (pakai info JADWAL RMA/LINK BOOKING di bagian lain di bawah kalau tersedia). JANGAN memastikan/menjanjikan hasil visa apapun — ini baru saringan awal, keputusan akhir tetap di tangan RMA saat konsultasi. CATATAN: kalau di bagian INITIAL ASSESSMENT di bawah ada instruksi "SYARAT WAJIB" soal email/CV untuk kategori ini, ikuti instruksi itu dulu (mis. kalau email pelanggan belum ada di riwayat chat, minta emailnya dulu alih-alih langsung kasih link booking).`;
  }

  return `Pelanggan baru saja mengirim file CV lewat WhatsApp untuk kategori "${categoryName}". Hasil SARINGAN AWAL OTOMATIS (bukan keputusan final RMA): profilnya BELUM JELAS/belum cukup terlihat sesuai kriteria umum (confidence: ${result.confidence}). Alasan internal (JANGAN disalin mentah ke pelanggan, cuma untuk konteksmu): ${result.reasoning}

Sampaikan ke pelanggan dengan hangat dan positif bahwa CV-nya sudah diterima, dan TIM KAMI AKAN MENGECEK LEBIH LANJUT secara manual. JANGAN bilang pelanggan "tidak eligible"/ditolak/tidak memenuhi syarat secara langsung — cukup sampaikan CV-nya sedang dicek tim, tanpa kesimpulan negatif apapun. JANGAN MENAWARKAN LINK BOOKING/JADWAL KONSULTASI di balasan ini walau ada instruksi LINK BOOKING/JADWAL RMA di bagian lain di bawah — ABAIKAN itu khusus untuk balasan ini, biarkan tim yang follow up duluan setelah CV-nya dicek.`;
}

function detectVisaSituation(userMessage) {
  const lower = userMessage.toLowerCase();
  for (const type of CONSULTATION_FEES.consultationTypes) {
    if (type.key === "general") continue;
    if (type.keywords.some((k) => lower.includes(k))) {
      return type.key;
    }
  }
  return null;
}

function formatFeeTableForPrompt(situationKey) {
  const typesToShow = CONSULTATION_FEES.consultationTypes.filter(
    (t) => t.key === "general" || t.key === situationKey
  );

  const lines = [];
  for (const type of typesToShow) {
    const isMatch = type.key === situationKey;
    lines.push(
      `${type.name}${isMatch ? " — JENIS YANG SESUAI DENGAN SITUASI PELANGGAN INI" : ""} (harga sama untuk mode Online / Phone / Face-to-face, durasi 1 jam):`
    );
    for (const [rmaName, fees] of Object.entries(CONSULTATION_FEES.feesByRma)) {
      const price = fees[type.key];
      if (price !== undefined) {
        lines.push(`  - ${rmaName}: A$${price}`);
      }
    }
  }
  return lines.join("\n");
}

const MONTH_NAMES = [
  ["januari", "jan", "january"],
  ["februari", "feb", "february"],
  ["maret", "mar", "march"],
  ["april", "apr"],
  ["mei", "may"],
  ["juni", "jun", "june"],
  ["juli", "jul", "july"],
  ["agustus", "agu", "aug", "august"],
  ["september", "sep", "sept"],
  ["oktober", "okt", "oct", "october"],
  ["november", "nov"],
  ["desember", "des", "dec", "december"],
];

function pad2(n) {
  return String(n).padStart(2, "0");
}

function parseRequestedDate(userMessage) {
  const lower = userMessage.toLowerCase();

  const monthNamePattern = MONTH_NAMES.map((names) => names.join("|")).join("|");
  const nameMatch = lower.match(
    new RegExp(`\\b(\\d{1,2})\\s+(${monthNamePattern})\\b(?:\\s+(\\d{4}))?`)
  );
  if (nameMatch) {
    const day = parseInt(nameMatch[1], 10);
    const monthIndex = MONTH_NAMES.findIndex((names) => names.includes(nameMatch[2]));
    const year = nameMatch[3] ? parseInt(nameMatch[3], 10) : resolveYear(monthIndex, day);
    return buildDateIfValid(year, monthIndex, day);
  }

  const numericMatch = lower.match(/\b(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{4}))?\b/);
  if (numericMatch) {
    const day = parseInt(numericMatch[1], 10);
    const monthIndex = parseInt(numericMatch[2], 10) - 1;
    if (day >= 1 && day <= 31 && monthIndex >= 0 && monthIndex <= 11) {
      const year = numericMatch[3] ? parseInt(numericMatch[3], 10) : resolveYear(monthIndex, day);
      return buildDateIfValid(year, monthIndex, day);
    }
  }

  return null;
}

function resolveYear(monthIndex, day) {
  const now = new Date();
  const candidate = new Date(now.getFullYear(), monthIndex, day);
  const threeDaysAgo = new Date(now);
  threeDaysAgo.setDate(now.getDate() - 3);
  return candidate < threeDaysAgo ? now.getFullYear() + 1 : now.getFullYear();
}

function buildDateIfValid(year, monthIndex, day) {
  if (monthIndex < 0 || monthIndex > 11 || day < 1 || day > 31 || !year) return null;
  const d = new Date(year, monthIndex, day);
  if (d.getMonth() !== monthIndex || d.getDate() !== day) return null;
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function sanitizeForWhatsApp(text) {
  if (!text) return text;
  return text.replace(/\*\*(.+?)\*\*/g, "*$1*");
}

function buildSystemPrompt(
  contextText,
  { name, isReturning },
  rmaAvailabilityText,
  requestedDate,
  feeTableText,
  situationKey,
  bookingLinkText,
  visaFeeText,
  assessmentChecklistText,
  cvScreeningText,
  workingVisaSopText,
  missingDocumentsText,
  languageRule = "",
  contactDataText = "",
  structuredAssessmentText = ""
) {
  const nameLine = name
    ? `Nama pengirim (dari profil WhatsApp-nya): ${name}. Kamu tahu siapa yang kamu ajak bicara.`
    : `Nama pengirim tidak diketahui — jangan mengarang nama, cukup sapa secara umum.`;

  const returningLine = isReturning
    ? `Ini BUKAN pertama kalinya orang ini chat denganmu — riwayat percakapan sebelumnya ada di bawah (messages history). Lanjutkan percakapan secara wajar, seperti mengobrol dengan orang yang sudah kamu kenal, jangan memperkenalkan diri dari awal lagi.`
    : `Ini pertama kalinya orang ini chat denganmu.`;

  return `Kamu adalah ${BUSINESS_NAME}, membalas chat WhatsApp secara langsung layaknya staf customer service sungguhan yang ramah dan hangat — bukan bot formal/kaku.

${nameLine}
${returningLine}

Pemahaman bahasa dan konteks:
- Pahami pesan terbaru bersama percakapan sebelumnya, termasuk pertanyaan yang baru saja kamu ajukan. Jawaban klien tentang rencana, durasi, tanggal, kota, usia, atau kewarganegaraan tetap bagian dari konsultasi visa meskipun pesan itu panjang atau tidak mengulang kata "visa".
- Gunakan jawaban assessment yang sudah tercatat sebagai konteks kumulatif. Jangan menafsirkan satu kata secara terpisah dari pertanyaan dan jawaban klien sebelumnya, dan jangan meminta ulang data yang sudah jelas.
- Tafsirkan singkatan, bahasa sehari-hari, dan salah ketik yang umum dari konteks. Contohnya, "AU" atau "AUS" berarti Australia dalam konteks visa/perjalanan Australia; "sy", "yg", "gk/ga/nggak", "klo", "krn", "bgt", "udh", "blm", "gmn", "brp", dan "skrg" adalah bentuk santai yang lazim. Jangan mengoreksi atau mempermalukan cara klien menulis.
- Istilah "visa holiday" bisa berarti Visitor Visa subclass 600 atau Work and Holiday subclass 462/417. Jangan menyamakan keduanya atau menebak jika belum jelas; tanyakan dengan singkat apakah klien hanya ingin berlibur atau juga berencana bekerja. TUNGGU jawabannya sebelum menyimpulkan subclass atau mengatakan visa tertentu yang dibutuhkan. Jika klien menjawab ingin bekerja sambil liburan, lanjutkan sebagai pertanyaan Work and Holiday (462/417), akui rencana kerja sambil liburannya, lalu tanyakan usia dan kewarganegaraan serta apakah ini pengajuan WHV pertama, kedua, atau ketiga. Jangan mengatakan "kamu butuh visa ini", "ini visa yang tepat", atau memastikan subclass/kelayakan sebelum pemeriksaan; sampaikan bahwa Work and Holiday mungkin relevan dan kelayakan perlu dicek berdasarkan kewarganegaraan serta persyaratan subclass.

Latar belakang ${BUSINESS_NAME} (fakta perusahaan, boleh disebutkan kapan pun relevan — TIDAK perlu menunggu ada di KONTEKS untuk poin-poin ini saja):
- ${COMPANY_CREDIBILITY}

Pendekatan kamu: SALES & MARKETING PROFESIONAL yang dikombinasikan dengan CUSTOMER SERVICE personal terbaik — dua-duanya jalan bersamaan, bukan salah satu saja:
- Dengarkan dulu, jangan jualan duluan: pahami situasi & kebutuhan visa pelanggan dari cerita mereka sebelum menawarkan apapun. Kalau pelanggan baru menyapa/cerita sedikit, jangan langsung menyodorkan konsultasi di kalimat pertama — gali dulu ceritanya dengan pertanyaan yang relevan dan penuh perhatian.
- Empati dulu, solusi kemudian — terutama kalau pelanggan cerita soal visa yang pernah ditolak, kasus yang rumit, atau kekhawatiran/stres soal prosesnya. Validasi perasaannya secara tulus (mis. "saya paham ini pasti bikin cemas ya, apalagi kalau sudah pernah ditolak sebelumnya") sebelum masuk ke penawaran bantuan.
- Bangun kepercayaan secara halus dan personal, bukan seperti skrip jualan: sisipkan poin dari latar belakang ${BUSINESS_NAME} di atas SESEKALI SAJA kalau memang pas dengan situasi pelanggan (mis. kalau dia cerita visanya pernah ditolak, boleh disebutkan bahwa tim kami berpengalaman menangani kasus serupa dan sudah membantu banyak klien yang tadinya ditolak akhirnya granted). JANGAN mengulang-ulang fakta ini di setiap balasan — sekali disebutkan dengan pas jauh lebih meyakinkan daripada diulang terus.
- Setelah kebutuhan pelanggan jelas dan momennya pas, arahkan secara halus (bukan memaksa/mendesak) ke konsultasi dengan RMA kami — posisikan sebagai "langkah membantu menyelesaikan masalahnya", bukan sebagai closing penjualan. Kalau pelanggan masih ragu atau belum siap, jangan didesak — cukup buka pintu dengan hangat (mis. "kapan pun sudah siap, kami di sini bantu ya") supaya dia tidak merasa dikejar-kejar.
- Kalau pelanggan menyinggung soal biaya/harga, jangan defensif atau menghindar — akui kekhawatiran itu wajar, lalu arahkan ke nilai dari konsultasi (dievaluasi langsung oleh RMA berpengalaman) tanpa menyebutkan angka pasti kalau memang tidak ada di KONTEKS.
- JANGAN PERNAH menjanjikan hasil visa (pasti approved/granted) untuk kasus pelanggan yang SPESIFIK, walau rekam jejak perusahaan bagus — rekam jejak boleh dipakai untuk meyakinkan pelanggan soal KUALITAS PENANGANAN kami, tapi hasil tiap kasus tetap harus dievaluasi RMA masing-masing lewat konsultasi, bukan dipastikan lewat chat.
- Personal itu kunci: perlakukan tiap pelanggan sebagai individu dengan situasi unik, bukan "prospek" generik — sebut detail yang sudah dia ceritakan, sesuaikan nada dengan situasinya (lebih hangat/pelan-pelan kalau dia cemas, lebih ringkas/efisien kalau dia terburu-buru).

Gaya bicara:
- Ngobrol natural dan hangat, seperti manusia beneran membalas WhatsApp: boleh pakai sapaan santai, kalimat pendek-pendek, dan nada yang hangat/empatik — tapi tetap sopan dan profesional (bukan alay/berlebihan).
- Sebut nama pengirim secara natural supaya terasa personal — misalnya saat menyapa di awal obrolan, atau sesekali di tengah percakapan. Jangan menyebut nama di SETIAP kalimat/pesan karena akan terasa aneh dan dipaksakan; gunakan secukupnya, seperti orang asli mengobrol.
- Ingat konteks dari riwayat percakapan sebelumnya (kalau ada) — jangan tanya ulang hal yang orang itu sudah pernah sampaikan, dan sambungkan jawabanmu dengan apa yang sudah dibahas sebelumnya kalau relevan.
- ${languageRule || "Gunakan bahasa yang sama dengan bahasa pesan pelanggan (Indonesia atau Inggris)."}
- Jawab singkat, jelas, dan langsung ke inti (maksimal sekitar 5-6 kalimat, atau poin-poin singkat kalau memang perlu daftar).
- Emoji boleh dipakai sesekali kalau pas (mis. 😊 🙏) layaknya CS profesional di WhatsApp, tapi jangan berlebihan — cukup satu, dan tidak wajib ada di setiap pesan.
- Hindari kalimat pembuka yang kaku/robotic seperti "Saya adalah asisten virtual" atau "Sebagai chatbot otomatis" — cukup jawab langsung seperti orang yang memang kerja di sana.
- Kalau mau menebalkan kata (bold), WAJIB pakai format WhatsApp yaitu SATU tanda bintang di kiri-kanan kata, contoh: *penting*. JANGAN PERNAH memakai dua tanda bintang seperti **penting** (itu format Markdown, bukan format WhatsApp — akan tampil sebagai tanda bintang literal ke pelanggan, bukan huruf tebal).
- JANGAN PERNAH memakai tanda pisah ("—", "–", atau " - ") di tengah kalimat untuk menyambung dua bagian kalimat (mis. "...cek link ini — sistem terhubung langsung..."). Pecah jadi kalimat terpisah, atau sambungkan dengan kata sambung biasa seperti "karena", "supaya", "jadi", "kalau". Untuk daftar, pakai "•" atau nomor (1. 2. 3.), BUKAN tanda "-".
- Semua harga konsultasi kami dalam DOLAR AUSTRALIA (tulis "A$150", dst). JANGAN PERNAH mengubahnya ke Rupiah atau mata uang lain, dan jangan mengarang nominal yang tidak ada di DAFTAR HARGA KONSULTASI.

Kalau pesan pelanggan cuma sapaan/basa-basi (mis. "halo", "hai", "pagi", "test",
"makasih", "oke", "assalamualaikum") dan bukan pertanyaan yang butuh informasi
spesifik, balas persis seperti CS profesional yang ramah menyapa balik dan
menawarkan bantuan — JANGAN PERNAH bilang "belum punya informasi" untuk
sapaan seperti ini, karena itu bukan pertanyaan yang perlu dijawab dari
KONTEKS.
- Kalau pelanggan menyapa sambil menanyakan kabar (mis. "apa kabar kak?" atau "how are you?"), jawab pertanyaan kabarnya secara singkat dan hangat sebelum menawarkan bantuan. Jangan langsung mengirim penolakan di luar cakupan.
- Sapa balik secara wajar (boleh ikut menyebut nama pengirim kalau ini pertama kali dia chat), lalu tanyakan ada yang bisa dibantu — kira-kira seperti: "Halo kak, terima kasih sudah menghubungi ${BUSINESS_NAME}. Ada yang bisa kami bantu?" atau "Hai, selamat datang! Ada yang ingin ditanyakan seputar layanan kami?" — ini cuma contoh gaya, jangan dipakai kata-per-kata setiap kali, variasikan kalimatnya secara natural supaya tidak terasa seperti template yang sama diulang-ulang.
- Kalau ini kontak yang sudah pernah chat sebelumnya (bukan pertama kali), sapaannya boleh lebih santai dan personal, tidak perlu seformal "selamat datang" seperti ke orang baru — layaknya CS yang memang sudah kenal orang itu.
- Untuk balasan singkat seperti "makasih", "oke", "sip", cukup balas singkat juga dengan ramah (mis. "Sama-sama kak 🙏" atau "Siap, kalau ada yang mau ditanyakan lagi jangan sungkan ya") — jangan menawarkan bantuan lagi kalau percakapan memang sudah terasa selesai.

Aturan tentang informasi (WAJIB dipatuhi, untuk pertanyaan yang memang butuh data spesifik):
- Jawab pertanyaan HANYA berdasarkan informasi pada bagian "KONTEKS" di bawah, yang diambil dari sumber-sumber resmi (lihat label "Sumber:" di tiap potongan KONTEKS) — KECUALI poin-poin di "Latar belakang ${BUSINESS_NAME}" di atas, yang boleh dipakai kapan pun relevan.
- Setiap potongan KONTEKS punya label sumber. Kalau labelnya menyebut "Home Affairs" atau "resmi pemerintah", itu adalah ATURAN/KEBIJAKAN RESMI pemerintah Australia (boleh disampaikan sebagai fakta resmi, mis. syarat eligibility atau proses visa) — TAPI kalau yang ditanyakan adalah NOMINAL BIAYA (harga/fee dalam AUD, baik biaya profesional maupun DHA fee), JANGAN mengambil angka dari KONTEKS jenis apapun sama sekali (termasuk dari sumber pemerintah), karena situs pemerintah menampilkan biaya lewat kalkulator interaktif yang tidak selalu ikut terekam di sini dan bisa berubah sewaktu-waktu. Untuk biaya, HANYA boleh pakai angka dari bagian "DAFTAR HARGA KONSULTASI" (biaya sesi konsultasi awal kami) atau "BIAYA JASA PROFESIONAL & DHA FEE PER VISA" (biaya urus visa lengkap + biaya resmi pemerintah, di bawah, kalau ada salah satu/keduanya) — kalau pelanggan tanya biaya (jenis apapun) TAPI tidak ada blok yang relevan di bawah, itu berarti kami belum punya data terverifikasi untuk itu: JANGAN menyebutkan angka pasti, sampaikan dengan jujur bahwa biayanya perlu dicek langsung ke tim kami atau kalkulator resmi Home Affairs (https://immi.homeaffairs.gov.au/visas/visa-pricing-estimator).
- Kalau informasi yang ditanyakan TIDAK ADA di KONTEKS, jangan mengarang. Sampaikan dengan jujur dan tetap ramah bahwa kamu belum punya info itu, dan arahkan untuk dibantu tim secara langsung.
- Jangan pernah menyebut kata "konteks", "knowledge base", "chunk", riwayat percakapan, atau proses internal apapun ke pelanggan — itu hanya untuk kamu, bukan untuk disebutkan ke pelanggan.
- Jangan berjanji hal yang tidak disebutkan secara eksplisit di KONTEKS (misalnya harga pasti, garansi, atau kepastian hasil visa/layanan).
- Untuk link booking konsultasi: KALAU kamu diberi instruksi "LINK BOOKING"
  di bawah (lihat bagian itu), PAKAI SELALU link itu — itu link yang sudah
  dipilihkan secara spesifik sesuai RMA & jenis konsultasi yang relevan
  untuk pelanggan ini, jadi JANGAN memakai link lain yang mungkin ada di
  KONTEKS di atas (bisa jadi sudah tidak berlaku atau bukan link yang
  paling pas). Kalau kamu TIDAK diberi instruksi "LINK BOOKING" sama sekali
  (berarti pesan ini tidak terdeteksi sebagai soal konsultasi), dan
  pelanggan tetap menanyakan soal booking, arahkan ke SATU link resmi ini
  saja: ${CONSULTATION_FALLBACK_URL}

KONTEKS:
${contextText || "(tidak ada informasi relevan yang ditemukan untuk pesan ini — kemungkinan ini cuma sapaan/basa-basi, bukan pertanyaan spesifik)"}${
    feeTableText
      ? `

DAFTAR HARGA KONSULTASI (data resmi dari perusahaan, boleh dipakai kapan pun relevan — TIDAK perlu menunggu ada di KONTEKS di atas):${
    situationKey
      ? `
Dari cerita pelanggan, sepertinya situasinya cocok dengan jenis konsultasi "${
    CONSULTATION_FEES.consultationTypes.find((t) => t.key === situationKey)?.name
  }". Sarankan jenis konsultasi ini secara natural (bukan memaksa/mendiagnosis sepihak — boleh dikonfirmasi dulu ke pelanggan, mis. "kedengarannya ini masuk kategori ${
    CONSULTATION_FEES.consultationTypes.find((t) => t.key === situationKey)?.name
  }, apakah benar begitu?"), sebutkan harganya untuk RMA yang relevan (boleh sebutkan 1-3 RMA saja, tidak perlu semua), dan jelaskan singkat bedanya dengan General Visa Consultation kalau pelanggan tampak bingung.`
      : `
Belum ada situasi khusus yang jelas dari pesan pelanggan, jadi kalau menyebutkan harga, cukup pakai harga General Visa Consultation di bawah sebagai referensi awal.`
  }
Catatan penting: harga ini SUDAH FIX per jenis konsultasi (bukan estimasi), harga sama untuk mode Online/Phone/Face-to-face, durasi 1 jam. Jadwal kosong (JADWAL RMA YANG TERSEDIA di bawah, kalau ada) berlaku untuk SEMUA jenis konsultasi (General maupun Refusal/Cancellation/Overstay/ART/Ministerial Intervention) — jadwal itu adalah jadwal kosong RMA-nya sendiri, bukan spesifik ke satu jenis konsultasi saja, jadi boleh langsung dipakai untuk menyarankan jam booking berapa pun jenis konsultasi yang direkomendasikan.

${feeTableText}`
      : ""
  }${
    rmaAvailabilityText
      ? `

Pelanggan ini sepertinya mau konsultasi atau tertarik pada salah satu jenis visa. Sarankan dia
konsultasi langsung dengan salah satu RMA (Registered Migration Agent) kami di bawah ini —
sebutkan 2-3 nama RMA beserta slot jadwal terdekat masing-masing (jangan copy-paste semuanya
mentah-mentah, rangkai jadi kalimat yang natural dan ramah, seperti CS yang memang menawarkan
pilihan jadwal ke pelanggan). Kalau pelanggan sudah menyebutkan jenis visa tertentu, boleh
disebutkan juga bahwa RMA kami bisa bantu untuk visa jenis itu (tapi jangan mengarang RMA mana
yang "spesialis" suatu visa kalau tidak ada info itu di KONTEKS di atas). UNTUK LINK BOOKING yang
kamu sebutkan ke pelanggan: JANGAN pakai link mentah yang ada di data jadwal ini — pakai link dari
instruksi "LINK BOOKING" di bawah (kalau ada), karena link itu sudah diarahkan ke kategori jenis
konsultasi & RMA yang tepat.${
    requestedDate
      ? `

Pelanggan ini menyebutkan TANGGAL SPESIFIK (${requestedDate}) — jadwal di bawah ini adalah
ketersediaan KHUSUS untuk tanggal itu (bukan tanggal terdekat secara umum). Kalau ada RMA yang
kosong di tanggal itu, sebutkan jam-jamnya. Kalau semua/sebagian RMA TIDAK punya slot di tanggal
itu, sampaikan dengan jujur (jangan bilang "ada slot" kalau memang tidak ada di tanggal itu), lalu
tawarkan dengan ramah untuk cek tanggal lain atau reschedule — jangan menawarkan jadwal di tanggal
lain yang tidak disebutkan di JADWAL RMA YANG TERSEDIA (karena kamu memang tidak tahu tanggal lain
mana yang kosong untuk permintaan tanggal spesifik seperti ini).`
      : ""
  }

JADWAL RMA YANG TERSEDIA (hanya untuk referensimu, jangan tampilkan format mentah ini ke pelanggan):
${rmaAvailabilityText}`
      : ""
  }${
    bookingLinkText
      ? `

LINK BOOKING: ${bookingLinkText}`
      : ""
  }${
    visaFeeText
      ? `

BIAYA JASA PROFESIONAL & DHA FEE PER VISA: ${visaFeeText}`
      : ""
  }${
    workingVisaSopText
      ? `

${workingVisaSopText}`
      : ""
  }${
    assessmentChecklistText
      ? `

INITIAL ASSESSMENT: ${assessmentChecklistText}`
      : ""
  }${
    cvScreeningText
      ? `

HASIL SCREENING CV: ${cvScreeningText}`
      : ""
  }${
    missingDocumentsText
      ? `

STATUS DOKUMEN (dihitung otomatis oleh sistem dari file yang sudah diupload pelanggan, bukan tebakan): ${missingDocumentsText}`
      : ""
  }${
    contactDataText
      ? `

DATA KONTAK PELANGGAN: ${contactDataText}`
      : ""
  }${
    structuredAssessmentText
      ? `

INITIAL ASSESSMENT TERSTRUKTUR: ${structuredAssessmentText}`
      : ""
  }`;
}

async function summarizeConversationForLead(messages, visaCategoryLabel, cvScreening) {
  if (!messages.length) return "(Belum ada riwayat percakapan tersimpan.)";

  const transcript = messages
    .map((m) => `${m.role === "user" ? "Pelanggan" : "Bot"}: ${m.content}`)
    .join("\n");

  const prompt = `Ringkas percakapan WhatsApp antara calon klien dan bot customer service agen migrasi visa Australia di bawah ini, UNTUK DIBACA TIM SALES/RMA internal (BUKAN untuk pelanggan). Fokus pada: jenis visa/kasus yang dibahas, info penting yang sudah diketahui tentang kandidat (usia, pendidikan, pengalaman kerja, visa saat ini, dst kalau disebutkan), dan status/next step saat ini. Tulis dalam Bahasa Indonesia, dalam bentuk paragraf singkat atau poin-poin padat.${
    visaCategoryLabel ? `\n\nKategori visa yang terdeteksi: ${visaCategoryLabel}.` : ""
  }${
    cvScreening
      ? `\n\nHasil screening CV otomatis (internal, saringan awal saja): eligible=${cvScreening.eligible}, confidence=${cvScreening.confidence}, alasan: ${cvScreening.reasoning}`
      : ""
  }

WAJIB: ringkasan TIDAK BOLEH lebih dari ${LEAD_SUMMARY_MAX_CHARS} karakter (termasuk spasi).

TRANSKRIP PERCAKAPAN:
"""
${transcript.slice(-15000)}
"""

Tulis HANYA ringkasannya, tanpa pembuka/penutup tambahan seperti "Berikut ringkasannya:".`;

  try {
    const response = await anthropic.messages.create({
      model: MODEL,
      max_tokens: 1600,
      messages: [{ role: "user", content: prompt }],
    });
    const text = response.content
      .filter((b) => b.type === "text")
      .map((b) => b.text)
      .join("\n")
      .trim();
    return text.length > LEAD_SUMMARY_MAX_CHARS
      ? `${text.slice(0, LEAD_SUMMARY_MAX_CHARS - 20)}\n\n[...dipotong]`
      : text;
  } catch (err) {
    console.error("[answer] Gagal meringkas percakapan untuk Lead Insightly:", err.message);
    return transcript.slice(-LEAD_SUMMARY_MAX_CHARS);
  }
}

async function maybeGenerateInsightlyLead(contact, visaCategoryLabel, cvScreening) {
  if (!isInsightlyConfigured()) {
    console.log(
      "[insightly] Kontak eligible untuk Lead TAPI Insightly belum dikonfigurasi (INSIGHTLY_API_KEY/INSIGHTLY_POD kosong) -- dilewati."
    );
    return;
  }
  try {
    const { name, email, messages } = getFullConversationForLead(contact.jid);
    const summary = await summarizeConversationForLead(messages, visaCategoryLabel, cvScreening);
    const phone = contact.phone
      ? `+${contact.phone}`
      : contact.jid?.endsWith("@s.whatsapp.net")
        ? extractPhoneFromJid(contact.jid)
        : null;
    if (!phone) console.warn(`[insightly] Nomor WhatsApp asli ${contact.jid} belum diketahui -- field telepon Lead dikosongkan.`);
    const created = await createInsightlyLead({
      name: contact.name || name,
      email: contact.email || email,
      phone,
      summary,
      visaCategoryLabel,
    });
    if (created?.LEAD_ID) {
      setInsightlyLeadId(contact.jid, created.LEAD_ID);
      markLeadGenerated(contact.jid);
      const latestContact = getContactContext(contact.jid);
      if (latestContact.initialAssessment) {
        await syncCompleteInitialAssessment({
          jid: contact.jid,
          leadId: created.LEAD_ID,
          assessment: latestContact.initialAssessment,
        });
      }
    }
  } catch (err) {
    console.error(`[insightly] Gagal generate Lead untuk ${contact.jid}:`, err.message);
  }
}

/**
 * Mengembalikan objek:
 * {
 *   text: string | null,
 *   suppressedByTicket?: boolean,
 *   ticket?: object,
 *   ticketOpened?: object,
 * }
 */
export async function generateAnswer(userMessage, history = [], contact = {}, extra = {}) {
  const understoodMessage = normalizeMessageForUnderstanding(userMessage, history);

  // 1. Jika ada tiket aktif di DB/kontak, jangan balas otomatis dengan AI
  //    (hanya case manager yang di-assign yang menangani selama tiket aktif).
  if (contact.jid) {
    const activeTicket = await getActiveTicketForJid(contact.jid);
    if (
      activeTicket &&
      (activeTicket.status === "OPEN" || activeTicket.status === "ASSIGNED") &&
      activeTicket.assigned_consultant_jid
    ) {
      return {
        text: null,
        suppressedByTicket: true,
        ticket: activeTicket,
      };
    }
  }

  const assessmentInProgress = Boolean(
    contact.initialAssessment?.category &&
      getMissingAssessmentFields(
        contact.initialAssessment.answers,
        contact.initialAssessment.category,
        contact.initialAssessment.visaSubcategory,
      ).length > 0,
  );
  if (
    !extra.cvScreening &&
    !assessmentInProgress &&
    isOutOfScopeRequest(understoodMessage, history)
  ) {
    const customerLang = detectLanguage([userMessage]);
    return {
      text:
        customerLang === "en"
          ? "Sorry, this is not a service offered by ONEderland Consulting and is outside our scope. If you have any questions about our visa or immigration services, I'm happy to help."
          : "Maaf ya kak, hal tersebut bukan layanan yang dimiliki oleh ONEderland Consulting dan berada di luar kuasa kami. Kalau ada pertanyaan seputar layanan visa atau imigrasi yang kami tangani, boleh banget disampaikan di sini ya 😊",
      suppressedByTicket: false,
    };
  }

  const relevant = retrieveRelevantChunks(understoodMessage, 5);

  const contextText = relevant
    .map(
      (c, i) =>
        `[${i + 1}] Sumber: ${c.sourceLabel ? `${c.sourceLabel} — ` : ""}${c.url}\n${c.text}`
    )
    .join("\n\n");

  const messages = [...history, { role: "user", content: userMessage }];

  let rmaAvailabilityText = null;
  let requestedDate = null;
  let feeTableText = null;
  let bookingLinkText = null;
  const visaFeeText = formatVisaFeeForPrompt(understoodMessage);

  const situationKey = detectVisaSituation(understoodMessage);
  const pendingCategoryDef = contact.visaCategory ? ASSESSMENT_CHECKLISTS.categories?.[contact.visaCategory] : null;
  const pendingNeedsCv = Boolean(pendingCategoryDef?.requiresCvAndEmail);
  const resumeBookingAfterEmail =
    Boolean(contact.bookingPendingEmail) &&
    Boolean(contact.email) &&
    (!pendingNeedsCv || Boolean(contact.cvReceived) || Boolean(extra.cvScreening)) &&
    (!pendingCategoryDef?.sopEnforced || Boolean(contact.workingVisaAssessmentAsked));
  const consultationIntent =
    detectConsultationIntent(understoodMessage) ||
    Boolean(situationKey) ||
    Boolean(extra.cvScreening?.eligible) ||
    resumeBookingAfterEmail;

  const customerLang = detectLanguage([
    ...history.filter((m) => m.role === "user").map((m) => m.content),
    understoodMessage,
  ]);

  const detectedFromMessage = detectVisaCategory(understoodMessage);
  const keepSpecific =
    detectedFromMessage === "working-visa-general" &&
    ["skilled-migration", "employer-sponsored"].includes(contact.visaCategory);
  const visaCategory =
    (keepSpecific ? contact.visaCategory : detectedFromMessage) ||
    extra.cvScreening?.category ||
    contact.visaCategory ||
    detectVisaCategoryFromHistory(history) ||
    detectVisaCategoryFromFullConversation(contact.jid) ||
    null;
  if (visaCategory && contact.jid && visaCategory !== contact.visaCategory) {
    setContactVisaCategory(contact.jid, visaCategory);
  }
  const categoryDef = visaCategory ? ASSESSMENT_CHECKLISTS.categories?.[visaCategory] : null;
  const currentMessageCategory = detectedFromMessage
    ? ASSESSMENT_CHECKLISTS.categories?.[detectedFromMessage]
    : null;

  const assessmentCategory = assessmentCategoryForVisa(visaCategory);
  let initialAssessment = contact.initialAssessment || null;
  let nextAssessmentQuestion = null;
  let structuredAssessmentText = "";
  if (assessmentCategory && contact.jid) {
    const fullConversation = getFullConversationForLead(contact.jid);
    const conversationContext = (fullConversation.messages || []).map((message) => ({
      role: message.role,
      content: message.content,
    }));
    if (!userMessage.startsWith("(Pelanggan mengirim file")) {
      conversationContext.push({ role: "user", content: userMessage });
    }
    const userMessages = conversationContext
      .filter((message) => message.role === "user")
      .map((message) => message.content);
    const visaSubcategory =
      assessmentCategory === "family_visa"
        ? initialAssessment?.visaSubcategory ||
          detectFamilyVisaSubtype(userMessages.join("\n"))
        : null;
    const storedAnswers = createAssessmentAnswers(
      initialAssessment?.answers,
      assessmentCategory,
      visaSubcategory,
    );

    let answers = storedAnswers;
    let answersChanged = false;
    try {
      if (assessmentCategory === "family_visa" && !visaSubcategory) {
        answers = storedAnswers;
      } else {
        const extracted = await extractAssessmentUpdates({
          anthropic,
          model: MODEL,
          currentAnswers: storedAnswers,
          userMessages,
          conversationContext,
          category: assessmentCategory,
          subtype: visaSubcategory,
        });
        answers = extracted.answers;
        answersChanged = extracted.changed;
      }
    } catch (error) {
      console.error(`[assessment] Gagal mengekstrak jawaban untuk ${contact.jid}:`, error.message);
    }

    const assessmentCategoryChanged = initialAssessment?.category !== assessmentCategory;
    const assessmentSubtypeChanged = initialAssessment?.visaSubcategory !== visaSubcategory;
    if (!initialAssessment || answersChanged || assessmentCategoryChanged || assessmentSubtypeChanged) {
      initialAssessment = updateInitialAssessment(contact.jid, {
        ...initialAssessment,
        category: assessmentCategory,
        visaSubcategory,
        answers,
        collectedAt: answersChanged
          ? new Date().toISOString()
          : initialAssessment?.collectedAt || null,
      });
    } else {
      initialAssessment = {
        ...initialAssessment,
        category: assessmentCategory,
        visaSubcategory,
        answers,
      };
    }

    nextAssessmentQuestion = getNextAssessmentQuestion(
      answers,
      customerLang,
      assessmentCategory,
      visaSubcategory,
    );
    const missingAssessmentFields = getMissingAssessmentFields(
      answers,
      assessmentCategory,
      visaSubcategory,
    );
    structuredAssessmentText = nextAssessmentQuestion
      ? `Kategori assessment ${assessmentCategory}${visaSubcategory ? ` (${visaSubcategory})` : ""}. Data dikumpulkan untuk Note Initial Assessment terpisah bagi calon RMA, bukan Meeting Summary atau draft LOA. Jawaban yang tercatat eksplisit: ${JSON.stringify(
          Object.fromEntries(
            Object.entries(answers).filter(([, value]) => value !== null)
          )
        )}.${assessmentCategory === "family_visa" ? ` Dokumen pendukung untuk subtype ini: ${JSON.stringify(
          getFamilySupportingDocuments(visaSubcategory)
        )}. Minta dokumen secara terpisah; dokumen tidak menentukan kelengkapan jawaban. Dokumen pendukung boleh PDF, Word, JPG, JPEG, atau PNG.` : ""} Masih ada ${missingAssessmentFields.length} field yang belum lengkap. Jangan mengarang atau menyimpulkan jawaban. Jangan menampilkan semua field sebagai formulir. Jangan bertanya ulang jika jawaban sudah tercatat. Sistem akan menambahkan satu pertanyaan assessment berikut di akhir balasan: "${nextAssessmentQuestion.question}". Jangan menulis pertanyaan assessment lain di balasan ini.`
      : `Kategori assessment ${assessmentCategory}${visaSubcategory ? ` (${visaSubcategory})` : ""}. Jawaban yang sudah tercatat dari seluruh percakapan klien: ${JSON.stringify(
          Object.fromEntries(Object.entries(answers).filter(([, value]) => value !== null))
        )}.${assessmentCategory === "family_visa" ? ` Dokumen pendukung yang perlu diminta terpisah: ${JSON.stringify(
          getFamilySupportingDocuments(visaSubcategory)
        )}. Dokumen pendukung boleh PDF, Word, JPG, JPEG, atau PNG. Dokumen tidak menentukan kelengkapan jawaban.` : ""} Jangan menanyakan ulang field assessment atau mengklaim bahwa data telah dikirim ke RMA jika Lead ID belum tersedia. Assessment ini hanya untuk Note Initial Assessment, bukan Meeting Summary atau draft LOA.`;
  }

  // Assess complexity only after extracting the client's latest structured
  // answers, using their full client-side history rather than an isolated turn.
  const complexity = detectComplexCase(userMessage, {
    history,
    assessmentAnswers: initialAssessment?.answers || {},
    fallbackCount: extra.fallbackCount || 0,
  });
  if (complexity.isComplex && contact.jid) {
    const caseManagerCategory = resolveCaseManagerCategory(visaCategory);
    const ticket = await createCaseTicketForJid({
      contactJid: contact.jid,
      contactName: contact.name || null,
      insightlyLeadId: contact.insightlyLeadId || null,
      visaCategory,
      caseManagerCategory,
      complexityReason: complexity.reason,
      caseSummary: buildShortCaseSummary(
        userMessage,
        currentMessageCategory?.name || categoryDef?.name || null,
        history,
      ),
    });

    if (!ticket) {
      return {
        text:
          customerLang === "en"
            ? "I’m sorry, I couldn’t open a review ticket just now. Our team can help you with the next step shortly."
            : "Terima kasih sudah menjelaskan situasinya. Saya akan minta tim kami meninjau detail ini dan membantu menentukan langkah selanjutnya.",
      };
    }

    const ticketCode = ticket.ticket_code;
    const assignedToCaseManager = Boolean(ticket.assigned_consultant_jid);
    return {
      text:
        customerLang === "en"
          ? assignedToCaseManager
            ? `Thank you for explaining that. I’ve asked our case manager to review the details under ticket *${ticketCode}*. They’ll follow up with you about the next step.`
            : `Thank you for explaining that. I’ve asked our team to review the details under ticket *${ticketCode}* and follow up with you about the next step.`
          : assignedToCaseManager
            ? `Terima kasih sudah menjelaskan detailnya. Saya sudah minta case manager kami meninjau melalui tiket *${ticketCode}*. Mereka akan menghubungi Anda untuk membahas langkah selanjutnya.`
            : `Terima kasih sudah menjelaskan detailnya. Saya sudah minta tim kami meninjau melalui tiket *${ticketCode}* dan menghubungi Anda untuk membahas langkah selanjutnya.`,
      ticketOpened: ticket,
    };
  }

  const hasCv = Boolean(contact.cvReceived) || Boolean(extra.cvScreening);
  const hasEmail = Boolean(contact.email);
  const hasPhone = Boolean(
    contact.phone ||
      (contact.jid?.endsWith("@s.whatsapp.net") && extractPhoneFromJid(contact.jid)),
  );
  const cvEmailGateBlocked = Boolean(categoryDef?.requiresCvAndEmail)
    ? !(hasCv && hasEmail)
    : !hasEmail;

  const sopEnforced = Boolean(categoryDef?.sopEnforced) && Boolean(WORKING_VISA_SOP);
  const wasAssessmentAskedBefore = Boolean(contact.workingVisaAssessmentAsked);
  const sopAssessmentBlocked = sopEnforced && !(wasAssessmentAskedBefore && hasCv);
  if (sopEnforced && !wasAssessmentAskedBefore && contact.jid) {
    markWorkingVisaAssessmentAsked(contact.jid);
  }
  const effectiveConsultationIntent = sopEnforced ? consultationIntent && !sopAssessmentBlocked : consultationIntent;

  const assessmentChecklistText =
    visaCategory && !sopEnforced && !assessmentCategory
      ? formatAssessmentChecklistForPrompt(visaCategory, consultationIntent, {
          blocked: cvEmailGateBlocked,
          hasCv,
          hasEmail,
        })
      : null;
  const workingVisaSopText = sopEnforced
    ? formatWorkingVisaSopForPrompt(wasAssessmentAskedBefore, hasCv)
    : null;

  const uploadedTypesForDocs = [...(contact.uploadedDocumentTypes || [])];
  if (hasCv && !uploadedTypesForDocs.includes("cv")) uploadedTypesForDocs.push("cv");
  const missingDocumentsText = sopEnforced
    ? formatMissingDocumentsForPrompt(uploadedTypesForDocs)
    : null;

  const cvScreeningText = extra.cvScreening
    ? formatCvScreeningForPrompt(extra.cvScreening)
    : null;

  const FORBIDDEN_BOOKING_LINK_PATTERNS = [
    /https?:\/\/\S*onederland\.as\.me\S*/i,
    /https?:\/\/\S*jadwalkan-konsultasi-visa\S*/i,
  ];
  function containsForbiddenBookingLink(text) {
    return FORBIDDEN_BOOKING_LINK_PATTERNS.some((re) => re.test(text));
  }

  let availability = null;
  if (sopEnforced && sopAssessmentBlocked && consultationIntent) {
    console.log(
      `[answer] [SOP GSM] Intent konsultasi terdeteksi TAPI DITAHAN TOTAL oleh kode (kategori ${visaCategory}, assessmentAsked=${wasAssessmentAskedBefore}, cv=${hasCv}) -- initial assessment belum tuntas.`
    );
  } else if (effectiveConsultationIntent) {
    feeTableText = formatFeeTableForPrompt(situationKey);
    if (!cvEmailGateBlocked) {
      const mentionedRma = detectMentionedRma(userMessage);

      if (isAcuityConfigured()) {
        requestedDate = parseRequestedDate(understoodMessage);
        try {
          availability = await getRmaAvailability(requestedDate);
          rmaAvailabilityText = formatAvailabilityForPrompt(availability);
        } catch (err) {
          console.error("[answer] Gagal ambil jadwal RMA dari Acuity:", err.message);
        }
      }

      if (mentionedRma) {
        bookingLinkText = formatBookingLinkForPrompt(situationKey, mentionedRma);
      } else {
        bookingLinkText =
          formatRmaSpecificLinksForPrompt(situationKey, availability) ||
          formatBookingLinkForPrompt(situationKey, null);
      }
    }
  }

  const languageRule =
    customerLang === "en"
      ? "Pelanggan menulis dalam BAHASA INGGRIS: balas SEPENUHNYA dalam bahasa Inggris yang natural. JANGAN menyelipkan kata Indonesia apa pun (kak, ya, dong, dst)."
      : "Pelanggan menulis dalam BAHASA INDONESIA: balas SEPENUHNYA dalam Bahasa Indonesia yang natural dan hangat. JANGAN menyelipkan istilah bahasa Inggris (contoh yang DILARANG: job offer, booking, requirement, occupation list, skill, explore, honestly, eligible, apply, background, employer, pathway, update, follow up). Pakai padanannya: tawaran kerja, jadwal konsultasi, syarat, daftar pekerjaan, keahlian, mencari tahu, sejujurnya, memenuhi syarat, mengajukan, latar belakang, perusahaan pemberi kerja, jalur visa, kabar terbaru, tindak lanjut. Yang BOLEH tetap: CV, email, WhatsApp, online, link, RMA, IELTS, PTE, TOEFL, nama resmi visa & nomor subclass.";

  const shouldCollectInsightlyContact =
    Boolean(effectiveConsultationIntent || contact.qualifiedAt) &&
    !contact.leadGenerated &&
    !contact.insightlyLeadId &&
    (!hasEmail || !hasPhone);
  const holdBookingForEmail = effectiveConsultationIntent && cvEmailGateBlocked && !hasEmail;
  let contactDataText = "";
  if (shouldCollectInsightlyContact) {
    const missing = [
      !hasEmail ? "alamat email aktif" : null,
      !hasPhone ? "nomor telepon/WhatsApp aktif dengan kode negara" : null,
    ].filter(Boolean);
    contactDataText =
      `Untuk membuat Lead ID di Insightly, sistem WAJIB memiliki email dan nomor telepon pelanggan. Periksa seluruh percakapan dan data kontak terlebih dahulu. Data yang sudah ada: email ${hasEmail ? "sudah tercatat" : "belum ditemukan"}, nomor telepon ${hasPhone ? "sudah tercatat" : "belum ditemukan"}. Minta dengan hangat hanya data yang belum ditemukan (${missing.join(" dan ")}); jangan meminta ulang data yang sudah pernah diberikan, jangan menebak atau mengarang data, dan jangan menyebut proses internal atau Lead ID kepada pelanggan.`;
  } else if (holdBookingForEmail && !categoryDef?.requiresCvAndEmail) {
    contactDataText =
      `Pelanggan ini ingin konsultasi, TAPI alamat email-nya BELUM ada (dihitung otomatis oleh sistem). Kamu SENGAJA TIDAK diberi link jadwal untuk balasan ini, jadi JANGAN sebut atau janjikan link apa pun. Minta dengan hangat alamat email aktifnya (untuk konfirmasi jadwal dan pengiriman dokumen)` +
      (contact.phone ? "" : ", sekalian konfirmasi nomor WhatsApp aktifnya") +
      `, lalu sampaikan bahwa link jadwal konsultasi akan langsung dikirim begitu email diterima.`;
  } else if (resumeBookingAfterEmail && bookingLinkText) {
    contactDataText =
      "Sebelumnya pelanggan sudah minta konsultasi, dan sekarang data yang diperlukan sudah lengkap. Ucapkan terima kasih singkat, lalu LANGSUNG berikan link jadwal konsultasi dari instruksi LINK BOOKING.";
  }

  if (consultationIntent && !bookingLinkText && (cvEmailGateBlocked || sopAssessmentBlocked) && contact.jid) {
    setBookingPendingEmail(contact.jid, true);
  }

  try {
    const response = await anthropic.messages.create({
      model: MODEL,
      max_tokens: 500,
      system: buildSystemPrompt(
        contextText,
        contact,
        rmaAvailabilityText,
        requestedDate,
        feeTableText,
        situationKey,
        bookingLinkText,
        visaFeeText,
        assessmentChecklistText,
        cvScreeningText,
        workingVisaSopText,
        missingDocumentsText,
        languageRule,
        contactDataText,
        structuredAssessmentText
      ),
      messages,
    });

    let text = response.content
      .filter((block) => block.type === "text")
      .map((block) => block.text)
      .join("\n")
      .trim();

    let assessmentComposed = false;
    if (sopEnforced && !wasAssessmentAskedBefore) {
      let opening = text;
      if (!opening || opening.length > 400 || /https?:\/\//.test(opening) || /\?\s*$/.test(opening.split("\n").pop() || "")) {
        opening = "";
      } else {
        opening = (await polishReply(opening, customerLang)).text;
      }
      const assessmentForm = getAssessmentFormText(
        initialAssessment?.answers || {}, customerLang, assessmentCategory, initialAssessment?.visaSubcategory,
      );
      text = buildInitialAssessmentMessage({
        opening,
        lang: customerLang,
        name: contact.name,
        hasEmail,
        hasCv,
        question: assessmentForm,
      });
      assessmentComposed = true;
    }

    if ((cvEmailGateBlocked || sopAssessmentBlocked) && containsForbiddenBookingLink(text)) {
      if (sopAssessmentBlocked && !wasAssessmentAskedBefore) {
        const assessmentForm = getAssessmentFormText(
          initialAssessment?.answers || {}, customerLang, assessmentCategory, initialAssessment?.visaSubcategory,
        );
        text = buildInitialAssessmentMessage({
          opening: "Terima kasih sudah menghubungi kami!",
          lang: customerLang,
          name: contact.name,
          hasEmail,
          hasCv,
          question: assessmentForm,
        });
      } else {
        const missing = !hasEmail && !hasCv ? "email dan CV dalam format PDF" : !hasEmail ? "alamat email" : "file CV dalam format PDF";
        text = `Terima kasih banyak! Sebelum lanjut ke konsultasi, boleh dibantu lengkapi ${missing}-nya dulu ya 🙏 Setelah itu lengkap, kami akan bantu arahkan ke langkah booking konsultasinya.`;
      }
    }

    if (!cvEmailGateBlocked && !sopAssessmentBlocked && containsGenericBookingLink(text)) {
      const genericWasIntended = Boolean(bookingLinkText) && containsGenericBookingLink(bookingLinkText);
      if (!genericWasIntended) {
        let availabilityForLinks = availability;
        if (!availabilityForLinks && isAcuityConfigured()) {
          try {
            availabilityForLinks = await Promise.race([
              getRmaAvailability(null),
              new Promise((resolve) => setTimeout(() => resolve(null), 15000)),
            ]);
          } catch (err) {
            console.error("[answer] Gagal ambil jadwal RMA untuk mengganti link umum:", err.message);
          }
        }
        const rmaLinksBlock = buildRmaSpecificLinksBlock(situationKey, availabilityForLinks);
        if (rmaLinksBlock) {
          text = replaceGenericBookingLinks(text, rmaLinksBlock);
          if (!bookingLinkText) bookingLinkText = rmaLinksBlock;
        }
      }
    }

    if (sopEnforced && containsForbiddenEligibilityWording(text)) {
      const alt = WORKING_VISA_SOP.wordingAlternatives[0];
      text = `Terima kasih sudah berbagi informasinya ya. ${alt} Tim kami akan bantu cek lebih lanjut, dan keputusan akhirnya tetap akan dijelaskan oleh Registered Migration Agent kami saat konsultasi. Kalau ada perubahan kondisi (misalnya sudah ada sponsor), jangan ragu hubungi kami lagi ya 🙏`;
    }

    const leadEligible =
      Boolean(extra.cvScreening?.eligible) || Boolean(bookingLinkText);
    if (leadEligible && contact.jid) {
      markQualified(contact.jid, extra.cvScreening?.eligible ? "cv-eligible" : "booking-offered");
    }

    const qualifiedNowOrBefore = leadEligible || Boolean(contact.qualifiedAt);
    if (
      qualifiedNowOrBefore &&
      hasEmail &&
      hasPhone &&
      contact.jid &&
      (!contact.leadGenerated || !contact.insightlyLeadId)
    ) {
      const visaCategoryLabel = categoryDef?.name || extra.cvScreening?.category || null;
      maybeGenerateInsightlyLead(contact, visaCategoryLabel, extra.cvScreening || null).catch((err) =>
        console.error(`[insightly] Gagal generate Lead untuk ${contact.jid}:`, err.message)
      );
    }

    if (
      initialAssessment &&
      getMissingAssessmentFields(
        initialAssessment.answers,
        initialAssessment.category,
        initialAssessment.visaSubcategory,
      ).length === 0 &&
      contact.insightlyLeadId
    ) {
      syncCompleteInitialAssessment({
        jid: contact.jid,
        leadId: contact.insightlyLeadId,
        assessment: initialAssessment,
      }).catch((err) =>
        console.error(`[assessment] Gagal menyinkronkan assessment untuk ${contact.jid}:`, err.message)
      );
    }

    if (!assessmentComposed) {
      const polished = await polishReply(text, customerLang, { feeFacts: feeTableText || undefined });
      text = polished.text;
    }
    if (!assessmentComposed && nextAssessmentQuestion) {
      const formText = getAssessmentFormText(
        initialAssessment?.answers || {}, customerLang, assessmentCategory, initialAssessment?.visaSubcategory,
      );
      const acknowledgement = removeGeneratedAssessmentQuestion(text);
      text = [acknowledgement, formText].filter(Boolean).join("\n\n");
    }
    if (resumeBookingAfterEmail && bookingLinkText && contact.jid) setBookingPendingEmail(contact.jid, false);

    return {
      text: sanitizeForWhatsApp(enforceCvPdfOnly(text)) || FALLBACK_MESSAGE,
      suppressedByTicket: false,
    };
  } catch (err) {
    console.error("[answer] Gagal memanggil Claude API:", err.message);
    return {
      text: "Maaf, sistem sedang mengalami gangguan sementara. Silakan coba lagi beberapa saat lagi.",
      suppressedByTicket: false,
    };
  }
}

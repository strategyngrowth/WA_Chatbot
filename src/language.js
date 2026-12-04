// UPDATE 2026-12-01 (v16): menjaga balasan bot memakai SATU bahasa yang
// konsisten dan tidak terlihat seperti tulisan AI.
//
// Keluhan pemilik bisnis (tes 2026-12-01, kontak Salsabila):
//   1. Balasan Bahasa Indonesia penuh istilah Inggris ("job offer", "explore",
//      "honestly", "occupation list", "requirement", "booking", dst).
//   2. Tanda pisah ("—", " - ") dipakai untuk menyambung kalimat, kesannya AI.
//   3. Harga konsultasi (A$) ditulis dalam Rupiah karangan sendiri.
//
// Instruksi di prompt saja TERBUKTI tidak cukup (model tetap sering
// mencampur), jadi di sini ada pemeriksaan DETERMINISTIK setelah Claude
// membalas:
//   - detectLanguage(): bahasa pelanggan (id/en) dari pesan-pesannya.
//   - findLanguageIssues(): daftar istilah bahasa lain / mata uang salah.
//   - polishReply(): kalau ada masalah, minta Claude menulis ulang balasan
//     itu (link & angka dilindungi placeholder supaya tidak berubah), lalu
//     tanda pisah dibersihkan oleh cleanPunctuation().

import Anthropic from "@anthropic-ai/sdk";

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const MODEL = process.env.CLAUDE_MODEL || "claude-haiku-4-5-20251001";

// Kata penanda bahasa (kata fungsi yang sangat umum).
const ID_MARKERS = [
  "yang", "dan", "saya", "aku", "kak", "kakak", "mau", "apa", "bisa", "ada", "tidak", "nggak", "gak", "enggak",
  "sudah", "udah", "belum", "untuk", "dengan", "ini", "itu", "ya", "kerja", "kalau", "kalo", "boleh", "gimana",
  "bagaimana", "berapa", "dong", "sih", "nih", "terima", "kasih", "makasih", "halo", "selamat", "pagi", "siang",
  "sore", "malam", "di", "ke", "dari", "juga", "masih", "lagi", "atau", "agar", "supaya", "tolong", "mohon",
];
const EN_MARKERS = [
  "the", "i", "you", "is", "are", "what", "how", "can", "do", "does", "want", "to", "for", "my", "and", "have",
  "has", "would", "could", "please", "thanks", "thank", "hello", "hi", "visa", "work", "need", "about", "with",
  "am", "will", "this", "that", "there", "which", "when", "where", "much", "cost", "apply",
];

function tokens(text) {
  return (String(text || "").toLowerCase().match(/[a-z']+/g) || []);
}

/**
 * Tebak bahasa pelanggan dari pesan-pesannya (paling baru paling berbobot).
 * @param {string[]} texts pesan pelanggan, urut lama -> baru
 * @returns {"id"|"en"}
 */
export function detectLanguage(texts) {
  const list = (Array.isArray(texts) ? texts : [texts]).filter(Boolean).slice(-4);
  let id = 0;
  let en = 0;
  list.forEach((t, i) => {
    const weight = i === list.length - 1 ? 2 : 1;
    for (const w of tokens(t)) {
      if (ID_MARKERS.includes(w)) id += weight;
      if (EN_MARKERS.includes(w)) en += weight;
    }
  });
  // Default Indonesia (mayoritas pelanggan) kalau seri / tidak jelas.
  return en > id * 1.3 ? "en" : "id";
}

// Istilah Inggris yang TIDAK boleh muncul di balasan Bahasa Indonesia.
// Yang SENGAJA dibolehkan (umum dipakai di chat Indonesia / nama resmi):
// CV, email, WhatsApp, online, link, RMA, IELTS, PTE, TOEFL, Zoom, nama visa
// resmi (mis. "Skilled Independent"), nomor subclass.
const EN_JARGON = [
  "job offer", "offer", "explore", "exploring", "blank", "honestly", "requirement", "requirements", "occupation",
  "occupations", "occupation list", "skill", "skills", "booking", "book", "follow up", "follow-up", "update",
  "assessment", "eligible", "eligibility", "apply", "applying", "application", "background", "review", "pathway",
  "pathways", "employer", "qualification", "qualifications", "experience", "score", "basically", "actually",
  "by the way", "btw", "anyway", "ready", "sorry", "thanks", "thank you", "please", "step", "next step", "timeline",
  "deadline", "submit", "upload", "document", "documents", "consultation", "consult", "appointment", "schedule",
  "fee", "fees", "onshore", "offshore", "case", "advice", "feedback", "support", "customer", "option", "options",
  "process", "check", "details", "requirement list", "points test", "sponsorship", "nominate", "pending",
  "approved", "granted", "refused", "free", "available", "awesome", "great", "nice", "okay", "sure", "cool",
  "first", "next", "fyi", "asap", "best", "plan", "planning", "job", "jobs", "career", "field", "profile",
];
// Kata Indonesia yang tidak boleh ada di balasan Bahasa Inggris.
const ID_WORDS_IN_EN = [
  "kak", "kakak", "ya", "nggak", "gak", "sudah", "belum", "untuk", "dengan", "yang", "saya", "kami", "terima kasih",
  "silakan", "mohon", "boleh", "dong", "sih", "nih", "aja", "banget",
];
// Nama resmi visa/jenis konsultasi (bahasa Inggris) yang boleh tetap ada.
const ALLOWED_PROPER_NAMES = [
  "skilled independent", "skilled nominated", "skilled work regional", "skilled employer sponsored regional",
  "employer sponsored", "employer nomination scheme", "employer nomination", "temporary skill shortage",
  "skills in demand", "working holiday", "work and holiday", "general skilled migration", "general visa consultation",
  "australia visa refusal", "global talent", "national innovation", "partner visa", "student visa", "visitor visa",
  "prospective marriage", "ministerial intervention", "administrative review tribunal", "home affairs",
  "points tested", "skill assessment", "skills assessment",
];

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function stripProtected(text) {
  let t = String(text || "");
  t = t.replace(/https?:\/\/\S+/g, " ");
  t = t.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, " ");
  for (const name of ALLOWED_PROPER_NAMES) t = t.replace(new RegExp(escapeRe(name), "gi"), " ");
  return t;
}

/**
 * Cari masalah bahasa di balasan.
 * @returns {{foreign: string[], currency: boolean, dashes: boolean}}
 */
export function findLanguageIssues(text, lang) {
  const clean = stripProtected(text);
  const list = lang === "en" ? ID_WORDS_IN_EN : EN_JARGON;
  const foreign = [];
  for (const term of list) {
    const re = new RegExp(`(^|[^a-zA-Z])${escapeRe(term)}(?=$|[^a-zA-Z])`, "i");
    if (re.test(clean)) foreign.push(term);
  }
  // Harga konsultasi kita dalam dolar Australia -- Rupiah = pasti karangan.
  const currency = /\bRp\.?\s?\d|\b\d+\s?(ribu|rb|juta)\b|\brupiah\b|\bIDR\b/i.test(String(text || ""));
  const dashes = /[—–]|\s-\s/.test(String(text || ""));
  return { foreign: [...new Set(foreign)], currency, dashes };
}

/**
 * Bersihkan tanda pisah penyambung kalimat & bullet "-" supaya tidak
 * terkesan tulisan AI. Tanda hubung di dalam kata (cari-cari, 1-2) dan di
 * dalam link tetap dipertahankan.
 */
export function cleanPunctuation(text, lang = "id") {
  if (!text) return text;
  const urls = [];
  let t = String(text).replace(/https?:\/\/\S+/g, (u) => {
    urls.push(u);
    return `\u0000${urls.length - 1}\u0000`;
  });
  const until = lang === "en" ? " to " : " sampai ";
  t = t
    // rentang angka/harga: "A$150–A$450" -> "A$150 sampai A$450"
    .replace(/(\d)\s*[–—]\s*(?=(A\$|\$|AUD\s?)?\d)/g, `$1${until}`)
    // bullet "- " / "* " / "– " di awal baris -> "• "
    .replace(/^[ \t]*[-–—*][ \t]+/gm, "• ")
    // tanda pisah penyambung di tengah kalimat -> koma
    .replace(/\s*[—–]\s*/g, ", ")
    .replace(/\s+-\s+/g, ", ")
    // rapikan tanda baca hasil penggantian
    .replace(/,\s*([.,!?:;])/g, "$1")
    .replace(/([.!?:])\s*,\s*/g, "$1 ")
    .replace(/[ \t]+,/g, ",")
    .replace(/,(?=[A-Za-z])/g, ", ")
    .replace(/[ \t]{2,}/g, " ");
  return t.replace(/\u0000(\d+)\u0000/g, (_, i) => urls[Number(i)]);
}

/**
 * Kalau balasan mencampur bahasa / salah mata uang, tulis ulang lewat
 * Claude. Link, email, dan angka dilindungi placeholder & dicek setelahnya
 * -- kalau ada yang hilang, balasan asli yang dipakai (lebih aman).
 * @param {string} text balasan asli
 * @param {"id"|"en"} lang bahasa pelanggan
 * @param {{feeFacts?: string}} opts feeFacts = daftar harga resmi (A$) kalau relevan
 * @returns {Promise<{text: string, rewritten: boolean, issues: object}>}
 */
export async function polishReply(text, lang, opts = {}) {
  const issues = findLanguageIssues(text, lang);
  const needsRewrite = issues.foreign.length > 0 || issues.currency;
  let out = text;
  if (needsRewrite && process.env.LANGUAGE_REWRITE !== "off") {
    const protectedItems = [];
    const masked = String(text).replace(/https?:\/\/\S+|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, (m) => {
      protectedItems.push(m);
      return `[[P${protectedItems.length - 1}]]`;
    });
    const target = lang === "en" ? "English" : "Bahasa Indonesia";
    const instructions =
      lang === "en"
        ? `Rewrite the WhatsApp reply below fully in natural, warm English. Remove every Indonesian word (e.g. ${issues.foreign.join(", ") || "kak, ya"}).`
        : `Tulis ulang balasan WhatsApp di bawah ini sepenuhnya dalam Bahasa Indonesia yang natural, hangat, dan sopan seperti CS manusia. Ganti SEMUA istilah bahasa Inggris dengan padanan Indonesia yang umum dipakai (contoh: job offer = tawaran kerja, booking = jadwal konsultasi / pesan jadwal, requirement = syarat, occupation list = daftar pekerjaan, skill = keahlian, explore = mencari tahu, honestly = sejujurnya, eligible = memenuhi syarat, apply = mengajukan, background = latar belakang, employer = perusahaan pemberi kerja, pathway = jalur visa). Istilah yang ditemukan: ${issues.foreign.join(", ") || "(tidak ada)"}. Yang BOLEH tetap: CV, email, WhatsApp, online, link, RMA, IELTS, PTE, TOEFL, nama resmi visa (mis. "Skilled Independent"), nomor subclass.`;
    const currencyRule = issues.currency
      ? lang === "en"
        ? ` Consultation prices are in Australian dollars (A$), never in Rupiah. ${opts.feeFacts ? `Use ONLY these official prices: ${opts.feeFacts}` : "Remove any Rupiah amount and say the price will be confirmed by our team."}`
        : ` Harga konsultasi kami dalam dolar Australia (A$), JANGAN pernah dalam Rupiah. ${opts.feeFacts ? `Pakai HANYA harga resmi ini: ${opts.feeFacts}` : "Hapus nominal Rupiah dan sampaikan bahwa harga akan dikonfirmasi tim kami."}`
      : "";
    try {
      const response = await anthropic.messages.create({
        model: MODEL,
        max_tokens: 900,
        temperature: 0,
        system:
          `${instructions}${currencyRule} Pertahankan isi, maksud, urutan, sapaan, emoji, format tebal WhatsApp (*teks*), dan SEMUA placeholder [[P0]], [[P1]], dst persis apa adanya. ` +
          `Jangan memakai tanda pisah (— atau -) untuk menyambung kalimat; pakai koma, titik, atau kata sambung. Untuk daftar pakai "•" atau nomor. ` +
          `Jangan menambah informasi baru. Balas HANYA dengan teks hasil tulis ulang dalam ${target}, tanpa penjelasan apapun.`,
        messages: [{ role: "user", content: masked }],
      });
      let rewritten = response.content
        .filter((b) => b.type === "text")
        .map((b) => b.text)
        .join("\n")
        .trim();
      const allKept = protectedItems.every((_, i) => rewritten.includes(`[[P${i}]]`));
      if (rewritten && allKept) {
        rewritten = rewritten.replace(/\[\[P(\d+)\]\]/g, (_, i) => protectedItems[Number(i)]);
        out = rewritten;
        console.log(
          `[language] Balasan ditulis ulang (bahasa=${lang}, istilah=${issues.foreign.join(", ") || "-"}, mataUang=${issues.currency}).`
        );
      } else {
        console.warn("[language] Hasil tulis ulang kehilangan link/email -- balasan asli dipakai.");
      }
    } catch (err) {
      console.error("[language] Gagal menulis ulang balasan:", err.message);
    }
  }
  return { text: cleanPunctuation(out, lang), rewritten: out !== text, issues };
}

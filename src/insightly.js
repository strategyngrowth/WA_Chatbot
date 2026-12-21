// Generate Lead otomatis ke Insightly (CRM) untuk pelanggan yang sudah
// ELIGIBLE untuk konsultasi -- permintaan eksplisit pemilik bisnis
// (2026-11-24): "setiap client yang eligible" dicatat sebagai Lead di
// Insightly, termasuk info kontak (nama, email, nomor telepon) dan
// ringkasan keseluruhan diskusi (maksimal 5000 karakter).
//
// Desain mengikuti pola "nice to have, jangan ganggu balasan ke
// pelanggan" yang sama dengan upload CV ke Google Drive (src/drive.js):
// kalau Insightly belum dikonfigurasi atau API-nya gagal, bot TETAP
// membalas pelanggan seperti biasa -- cuma dicatat di log, tidak pernah
// melempar error yang menghentikan alur utama.
//
// Dipakai lewat API key Insightly langsung (BUKAN lewat jembatan Zapier
// seperti Acuity) -- keputusan eksplisit pemilik bisnis, 2026-11-24.
//
// Dokumentasi API Insightly (v3.1): https://api.insightly.com/v3.1/Help

const API_KEY = process.env.INSIGHTLY_API_KEY;
// "Pod" server Insightly akun Anda (mis. "na1", "eu1", "ap1", "au1") --
// terlihat di URL saat login ke Insightly (https://api.<pod>.insightly.com)
// atau di Insightly: Settings > API. WAJIB diisi dengan benar, pod yang
// salah akan membuat SEMUA panggilan API gagal (404/DNS error).
const POD = process.env.INSIGHTLY_POD;

// Penandaan Lead supaya bisa dibedakan dari leads sumber lain di akun
// Insightly yang sama (akun ini sudah menerima leads dari BANYAK sumber
// sejak 2021 -- Tawk.to, formulir web, chatbot lain di website, dll).
// Instruksi eksplisit pemilik bisnis (2026-11-24): Lead dari bot WhatsApp
// ini harus punya (1) Lead Source "Chatbots", (2) Category "ONE derland
// Consulting" (custom field `Category__c`, SATU spasi di "ONE derland"
// persis sesuai pilihan yang ada di akun Insightly), (3) tag "wachatbot".
//
// CATATAN PENTING: Lead Source "Chatbots" (LEAD_SOURCE_ID 3832232) TERNYATA
// SUDAH DIPAKAI chatbot lain di website ONEderland sejak 2025 -- BUKAN
// eksklusif untuk bot WhatsApp ini. Makanya tag "wachatbot" WAJIB ada di
// setiap Lead yang dibuat bot ini -- itu satu-satunya penanda yang
// benar-benar unik untuk bot WhatsApp (dipakai dashboard, oneland-dashboard,
// untuk memfilter leads sumber "Chatbots" + tag "wachatbot" SAJA, supaya
// tidak ikut menampilkan leads dari chatbot lain itu).
//
// (Sebelumnya, versi awal fitur ini sempat memakai Lead Source "WhatsApp"
// [ID 3391718] -- diganti ke "Chatbots" + tag "wachatbot" sesuai instruksi
// terbaru pemilik bisnis.)
const CHATBOT_LEAD_SOURCE_ID = process.env.INSIGHTLY_CHATBOT_LEAD_SOURCE_ID
  ? Number(process.env.INSIGHTLY_CHATBOT_LEAD_SOURCE_ID)
  : 3832232;
const LEAD_CATEGORY_VALUE = process.env.INSIGHTLY_LEAD_CATEGORY_VALUE || "ONE derland Consulting";
const LEAD_TAG = process.env.INSIGHTLY_LEAD_TAG || "wachatbot";
let leadCreationQueue = Promise.resolve();

// Batas keras ringkasan diskusi, sesuai permintaan eksplisit pemilik bisnis
// (2026-11-24): "merangkum keseluruhan diskusi maksimal 5000 karakter".
// Dipakai sebagai JARING PENGAMAN TERAKHIR (bukan cuma instruksi ke
// Claude) -- konsisten dengan pola "jangan percaya kepatuhan prompt
// sendirian" yang sudah berulang kali terbukti perlu di proyek ini.
export const LEAD_SUMMARY_MAX_CHARS = 5000;

export function isInsightlyConfigured() {
  return Boolean(API_KEY && POD);
}

function apiBase() {
  return `https://api.${POD}.insightly.com/v3.1`;
}

function authHeader() {
  // Insightly pakai HTTP Basic Auth: API key sebagai username, password
  // dikosongkan.
  const token = Buffer.from(`${API_KEY}:`).toString("base64");
  return { Authorization: `Basic ${token}` };
}

/**
 * Ekstrak nomor telepon dari JID WhatsApp (format "62812xxxx@s.whatsapp.net"
 * atau "62812xxxx@c.us" tergantung versi Baileys) -- angka sebelum "@" itu
 * SELALU nomor WhatsApp pelanggan (dengan kode negara, tanpa "+"), jadi
 * tidak perlu minta nomor telepon terpisah ke pelanggan (SUDAH otomatis
 * ada dari kontak yang chat).
 */
export function extractPhoneFromJid(jid) {
  if (!jid) return null;
  const digits = jid.split("@")[0].replace(/[^0-9]/g, "");
  return digits ? `+${digits}` : null;
}

/**
 * Pecah nama tampilan WhatsApp (pushName) jadi FIRST_NAME/LAST_NAME kasar
 * untuk field standar Insightly -- heuristik sederhana (kata pertama =
 * first name, sisanya = last name), karena Insightly MEWAJIBKAN minimal
 * salah satu dari FIRST_NAME/LAST_NAME diisi untuk membuat Lead.
 */
function splitName(name) {
  const trimmed = (name || "").trim();
  if (!trimmed) return { firstName: "Pelanggan", lastName: "WhatsApp" };
  const parts = trimmed.split(/\s+/);
  if (parts.length === 1) return { firstName: parts[0], lastName: "" };
  return { firstName: parts[0], lastName: parts.slice(1).join(" ") };
}

/**
 * Buat satu Lead baru di Insightly.
 *
 * @param {object} params
 * @param {string|null} params.name nama pelanggan (dari profil WhatsApp)
 * @param {string} params.email alamat email pelanggan (wajib, dari deteksi
 *   di percakapan -- lihat setContactEmail() di memory.js)
 * @param {string} params.phone nomor telepon/WhatsApp pelanggan (wajib,
 *   dari percakapan atau JID WhatsApp)
 * @param {string} params.summary ringkasan keseluruhan diskusi (SUDAH
 *   dipotong ke LEAD_SUMMARY_MAX_CHARS oleh pemanggil -- lihat
 *   summarizeConversationForLead() di answer.js)
 * @param {string|null} params.visaCategoryLabel label kategori visa yang
 *   terdeteksi (mis. "Skilled Migration (189/190/491)"), untuk konteks
 *   tambahan di ringkasan/judul Lead
 * @returns {Promise<{id: number}|null>} null kalau gagal (sudah di-log,
 *   TIDAK melempar error -- pemanggil tidak perlu try/catch tambahan)
 */
function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
}

function normalizePhone(value) {
  return String(value || "").replace(/\D/g, "");
}

async function searchLeadsByField(fieldName, fieldValue) {
  const url = new URL(`${apiBase()}/Leads/Search`);
  url.searchParams.set("field_name", fieldName);
  url.searchParams.set("field_value", fieldValue);
  url.searchParams.set("top", "500");
  const response = await fetch(url, { headers: authHeader() });
  if (!response.ok) {
    throw new Error(`Insightly duplicate lookup failed for ${fieldName} (HTTP ${response.status})`);
  }
  const records = await response.json();
  return Array.isArray(records) ? records : [];
}

async function findExistingLead(email, phone) {
  const normalizedEmail = normalizeEmail(email);
  const normalizedPhone = normalizePhone(phone);
  const candidates = new Map();

  if (normalizedEmail) {
    for (const lead of await searchLeadsByField("EMAIL", String(email).trim())) {
      if (normalizeEmail(lead.EMAIL) === normalizedEmail && lead.LEAD_ID) {
        candidates.set(lead.LEAD_ID, { lead, emailMatch: true, phoneMatch: false });
      }
    }
  }

  if (normalizedPhone) {
    const variants = [...new Set([String(phone).trim(), normalizedPhone, `+${normalizedPhone}`].filter(Boolean))];
    for (const variant of variants) {
      for (const lead of await searchLeadsByField("PHONE", variant)) {
        const phoneMatches = [lead.PHONE, lead.MOBILE].some(
          (value) => normalizePhone(value) === normalizedPhone,
        );
        if (!phoneMatches || !lead.LEAD_ID) continue;
        const existing = candidates.get(lead.LEAD_ID);
        candidates.set(lead.LEAD_ID, {
          lead,
          emailMatch: Boolean(existing?.emailMatch),
          phoneMatch: true,
        });
      }
    }
  }

  return [...candidates.values()].sort(
    (a, b) => Number(b.emailMatch && b.phoneMatch) - Number(a.emailMatch && a.phoneMatch),
  )[0]?.lead || null;
}

async function createInsightlyLeadOnce({ name, email, phone, summary, visaCategoryLabel }) {
  if (!email || !phone) {
    console.warn(
      "[insightly] Lead tidak dibuat karena email dan nomor telepon wajib tersedia untuk memperoleh Lead ID.",
    );
    return null;
  }

  if (!isInsightlyConfigured()) {
    console.log(
      "[insightly] INSIGHTLY_API_KEY/INSIGHTLY_POD belum diisi di .env -- lead TIDAK dibuat (fitur generate lead otomatis nonaktif)."
    );
    return null;
  }

  try {
    const existing = await findExistingLead(email, phone);
    if (existing?.LEAD_ID) {
      console.log(
        `[insightly] Lead ${existing.LEAD_ID} sudah ada untuk email/nomor yang cocok; pembuatan Lead duplikat dilewati.`,
      );
      return existing;
    }
  } catch (error) {
    console.error(`[insightly] Pemeriksaan duplikat gagal; Lead baru tidak dibuat: ${error.message}`);
    return null;
  }

  const { firstName, lastName } = splitName(name);
  const truncatedSummary =
    summary && summary.length > LEAD_SUMMARY_MAX_CHARS
      ? `${summary.slice(0, LEAD_SUMMARY_MAX_CHARS - 20)}\n\n[...dipotong, ringkasan asli lebih panjang]`
      : summary || "";

  const descriptionHeader = `Lead otomatis dari WhatsApp bot ONEderland.${
    visaCategoryLabel ? ` Kategori visa terdeteksi: ${visaCategoryLabel}.` : ""
  } Nomor WhatsApp: ${phone || "(tidak diketahui)"}.\n\n`;
  const leadDescription = `${descriptionHeader}${truncatedSummary}`.slice(0, LEAD_SUMMARY_MAX_CHARS);

  const payload = {
    FIRST_NAME: firstName,
    LAST_NAME: lastName || "-",
    EMAIL: email || undefined,
    PHONE: phone || undefined,
    MOBILE: phone || undefined,
    LEAD_DESCRIPTION: leadDescription,
    LEAD_SOURCE_ID: CHATBOT_LEAD_SOURCE_ID,
    CUSTOMFIELDS: [{ FIELD_NAME: "Category__c", FIELD_VALUE: LEAD_CATEGORY_VALUE }],
  };

  try {
    const res = await fetch(`${apiBase()}/Leads`, {
      method: "POST",
      headers: {
        ...authHeader(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      console.error(
        `[insightly] Gagal membuat Lead (HTTP ${res.status}): ${body.slice(0, 500)} -- payload yang dikirim: ${JSON.stringify(
          { ...payload, LEAD_DESCRIPTION: `(${leadDescription.length} karakter, disembunyikan dari log)` }
        )}`
      );
      return null;
    }
    const data = await res.json();
    console.log(`[insightly] Lead berhasil dibuat untuk ${name || "(tanpa nama)"} (ID Insightly: ${data?.LEAD_ID ?? "?"}).`);

    // Tag "wachatbot" WAJIB ditambahkan terpisah (Insightly tidak menerima
    // TAGS langsung di payload create Lead) -- lihat catatan di atas
    // kenapa tag ini krusial (Lead Source "Chatbots" dipakai bersama
    // dengan chatbot lain di website ONEderland). Gagal nge-tag TIDAK
    // membatalkan Lead yang sudah terbuat -- cuma di-log, supaya Lead tetap
    // tersimpan di Insightly walau penandaannya gagal.
    if (data?.LEAD_ID) {
      try {
        const tagRes = await fetch(`${apiBase()}/Leads/${data.LEAD_ID}/Tags`, {
          method: "PUT",
          headers: { ...authHeader(), "Content-Type": "application/json" },
          body: JSON.stringify([{ TAG_NAME: LEAD_TAG }]),
        });
        if (!tagRes.ok) {
          console.error(`[insightly] Lead ${data.LEAD_ID} terbuat TAPI gagal ditandai tag "${LEAD_TAG}" (HTTP ${tagRes.status}).`);
        }
      } catch (tagErr) {
        console.error(`[insightly] Lead ${data.LEAD_ID} terbuat TAPI gagal memanggil API tag:`, tagErr.message);
      }
    }

    return data;
  } catch (err) {
    console.error("[insightly] Gagal memanggil API Insightly:", err.message);
    return null;
  }
}

export function createInsightlyLead(params) {
  const operation = leadCreationQueue
    .catch(() => {})
    .then(() => createInsightlyLeadOnce(params));
  leadCreationQueue = operation.then(
    () => undefined,
    () => undefined,
  );
  return operation;
}

export async function upsertInsightlyAssessmentNote({ leadId, noteId = null, title, body }) {
  if (!isInsightlyConfigured()) {
    console.error("[insightly] Assessment Note tidak dikirim karena Insightly belum dikonfigurasi.");
    return null;
  }

  const numericLeadId = Number(leadId);
  if (!Number.isSafeInteger(numericLeadId) || numericLeadId <= 0) {
    console.error("[insightly] Assessment Note tidak dikirim karena Lead ID tidak valid.");
    return null;
  }

  const numericNoteId = noteId ? Number(noteId) : null;
  if (noteId && (!Number.isSafeInteger(numericNoteId) || numericNoteId <= 0)) {
    console.error("[insightly] Assessment Note tidak diperbarui karena Note ID tidak valid.");
    return null;
  }

  const payload = {
    ...(numericNoteId ? { NOTE_ID: numericNoteId } : {}),
    TITLE: title,
    BODY: body,
    LINK_SUBJECT_ID: numericLeadId,
    LINK_SUBJECT_TYPE: "Lead",
    VISIBLE_TO: "Everyone",
  };
  const endpoint = numericNoteId
    ? `${apiBase()}/Notes`
    : `${apiBase()}/Leads/${numericLeadId}/Notes`;

  try {
    const response = await fetch(endpoint, {
      method: numericNoteId ? "PUT" : "POST",
      headers: {
        ...authHeader(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      console.error(
        `[insightly] Gagal ${numericNoteId ? "memperbarui" : "membuat"} Assessment Note (HTTP ${response.status}).`
      );
      return null;
    }

    const data = await response.json().catch(() => null);
    const savedNoteId = data?.NOTE_ID || numericNoteId;
    if (!savedNoteId) {
      console.error("[insightly] Assessment Note tersimpan tanpa Note ID di respons; update berikutnya tidak aman.");
      return null;
    }
    console.log(
      `[insightly] Assessment Note ${numericNoteId ? "diperbarui" : "dibuat"} untuk Lead ${numericLeadId} (Note ID ${savedNoteId}).`
    );
    return savedNoteId;
  } catch (error) {
    console.error("[insightly] Gagal mengirim Assessment Note:", error.message);
    return null;
  }
}

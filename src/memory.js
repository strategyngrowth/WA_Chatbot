// Memori percakapan per kontak, disimpan permanen di disk (bukan cuma di
// memori proses) supaya bot tetap "ingat" orang yang pernah chat sebelumnya
// walau bot di-restart. Satu file JSON per kontak di data/conversations/.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { queueContactSync } from "./dashboard-sync.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONVERSATIONS_DIR = path.join(__dirname, "..", "data", "conversations");

// jumlah pesan (user+assistant digabung) yang disimpan permanen per kontak
const MAX_STORED_MESSAGES = 60;
// jumlah pesan terakhir yang dikirim sebagai konteks ke Claude tiap kali menjawab
const MAX_CONTEXT_MESSAGES = 12;

fs.mkdirSync(CONVERSATIONS_DIR, { recursive: true });

function fileFor(jid) {
  const safe = jid.replace(/[^a-zA-Z0-9._-]/g, "_");
  return path.join(CONVERSATIONS_DIR, `${safe}.json`);
}

function emptyContact(jid) {
  return {
    jid,
    name: null,
    messages: [],
    firstSeenAt: null,
    lastSeenAt: null,
    // Ditambahkan untuk gate email+CV WAJIB (kode, bukan cuma prompt) pada
    // kategori Skilled Migration & Employer Sponsored -- lihat
    // markCvReceived()/setContactEmail() di bawah dan pemakaiannya di
    // generateAnswer() (src/answer.js) & bot.js.
    cvReceivedAt: null,
    email: null,
    // UPDATE 2026-11-24 (SOP tim GSM/Working Visa Team): ditambahkan untuk
    // memaksa di level KODE bahwa initial assessment (11 pertanyaan baku +
    // general info + minta dokumen) BENAR-BENAR sudah ditampilkan ke
    // kontak ini sebelum bot boleh menyiapkan konten penawaran konsultasi
    // (jadwal RMA/link booking/daftar harga) untuk kategori Skilled
    // Migration & Employer Sponsored -- lihat markWorkingVisaAssessmentAsked()
    // di bawah dan `sopAssessmentBlocked` di generateAnswer() (src/answer.js).
    // Sebelumnya ini HANYA instruksi prompt ("gali dulu secara bertahap"),
    // terbukti tidak cukup (user melaporkan bot tetap menawarkan konsultasi
    // sebelum initial assessment dilakukan sama sekali) -- pola yang sama
    // persis dengan kegagalan gate email+CV prompt-murni (2026-09-16).
    workingVisaAssessmentAskedAt: null,
    // UPDATE 2026-11-24: ditambahkan untuk fitur generate Lead otomatis ke
    // Insightly (CRM) begitu kontak ini ELIGIBLE untuk konsultasi (lihat
    // maybeGenerateInsightlyLead() di src/answer.js & src/insightly.js).
    // Dicatat PERMANEN & SEKALI SAJA per kontak supaya tidak membuat Lead
    // duplikat di Insightly setiap kali kontak ini kirim pesan baru
    // sesudahnya.
    leadGeneratedAt: null,
    // UPDATE 2026-11-26: ditambahkan supaya bot bisa mengonfirmasi dokumen
    // APA SAJA yang sudah diupload kontak ini (dari hasil analisa jenis
    // dokumen di src/cv-screening.js/drive.js -- "cv", "passport",
    // "ijazah-sertifikat", dst) dan dengan begitu bisa menghitung dokumen
    // WAJIB (lihat data/assessment-checklists.json -> workingVisaSop.
    // requiredDocuments) yang BELUM diupload, secara deterministik (bukan
    // menebak dari riwayat chat) -- lihat markDocumentUploaded() di bawah
    // dan formatMissingDocumentsForPrompt() di src/answer.js.
    uploadedDocumentTypes: [],
    // UPDATE 2026-12-01 (v13): kategori visa terakhir yang terdeteksi untuk
    // kontak ini ("skilled-migration", "partner-family", dst -- key dari
    // data/assessment-checklists.json). Disimpan PERMANEN supaya aturan
    // per kategori (SOP GSM, gate email+CV, daftar dokumen yang kurang)
    // TIDAK hilang di tengah chat. Bug 2026-11-27: kategori sebelumnya
    // cuma ditebak dari 8 pesan terakhir pelanggan -- begitu 8 pesan itu
    // isinya cuma kiriman file / "halo kak" / "dokumen apa lagi?", kategori
    // tidak kebaca, SOP & daftar dokumen ikut hilang, dan bot menjawab
    // "dokumen sudah cukup" + memberi link booking umum. Lihat
    // setContactVisaCategory() di bawah & generateAnswer() di src/answer.js.
    visaCategory: null,
    // UPDATE 2026-12-01 (v14): data untuk funnel di dashboard (lihat
    // src/dashboard-sync.js). userMessageCount = total pesan dari pelanggan
    // (tidak ikut terpotong seperti `messages` yang cuma simpan 60 terakhir).
    // qualifiedAt = pertama kali kontak dinilai layak konsultasi (CV
    // screening eligible, atau bot menawarkan link booking RMA).
    userMessageCount: null,
    cvScreeningEligible: null,
    qualifiedAt: null,
    qualifiedReason: null,
    insightlyLeadId: null,
    initialAssessment: null,
    // UPDATE 2026-12-01 (v16): nomor WhatsApp ASLI pelanggan. JID "@lid"
    // (mis. 75312352198798@lid) BUKAN nomor telepon -- itu ID internal
    // WhatsApp, jadi nomor yang dulu dikirim ke Insightly salah. Nomor asli
    // diambil dari msg.key.senderPn (dikirim WhatsApp bersama pesan) di
    // bot.js, atau dari JID kalau formatnya @s.whatsapp.net.
    phone: null,
    // v16: true kalau bot menahan link booking karena email belum ada --
    // begitu email masuk, link booking langsung diberikan tanpa pelanggan
    // perlu minta ulang (lihat generateAnswer di src/answer.js).
    bookingPendingEmail: false,
  };
}

function loadContact(jid) {
  const file = fileFor(jid);
  try {
    const raw = fs.readFileSync(file, "utf-8");
    return { ...emptyContact(jid), ...JSON.parse(raw) };
  } catch {
    return emptyContact(jid);
  }
}

function saveContact(contact) {
  const file = fileFor(contact.jid);
  fs.writeFileSync(file, JSON.stringify(contact, null, 2), "utf-8");
  // v14: kirim statistik kontak ke dashboard (fire-and-forget, ditunda 3
  // detik, tidak pernah menghambat balasan -- lihat src/dashboard-sync.js).
  queueContactSync(contact);
}

/**
 * Ambil profil kontak (termasuk nama tersimpan) dan riwayat percakapan singkat
 * yang siap dikirim ke Claude sebagai konteks.
 */
export function getContactContext(jid) {
  const contact = loadContact(jid);
  const recent = contact.messages.slice(-MAX_CONTEXT_MESSAGES);
  const history = recent.map((m) => ({ role: m.role, content: m.content }));
  const uploadedDocumentTypes = new Set(contact.uploadedDocumentTypes || []);
  // Older bot versions recorded the received file in chat history but only
  // marked its type after a successful Drive upload. Recover those types so a
  // Drive OAuth outage does not cause the client to be asked for the same file.
  for (const message of contact.messages) {
    if (message.role !== "user") continue;
    const match = String(message.content || "").match(/-- bukan CV, jenis: ([a-z-]+)/i);
    if (match) uploadedDocumentTypes.add(match[1].toLowerCase());
  }
  return {
    name: contact.name,
    history,
    isReturning: contact.messages.length > 0,
    // Status WAJIB email+CV (dipakai untuk gate KODE di generateAnswer(),
    // bukan cuma instruksi prompt -- lihat src/answer.js) -- disimpan
    // permanen per kontak supaya tidak hilang walau bot restart / ganti
    // sesi chat.
    cvReceived: Boolean(contact.cvReceivedAt),
    email: contact.email || null,
    // Status SOP initial assessment (Working Visa Team) -- lihat catatan di
    // emptyContact() di atas & markWorkingVisaAssessmentAsked() di bawah.
    workingVisaAssessmentAsked: Boolean(contact.workingVisaAssessmentAskedAt),
    // Status generate Lead Insightly -- lihat catatan di emptyContact() di
    // atas & markLeadGenerated()/getFullConversationForLead() di bawah.
    leadGenerated: Boolean(contact.leadGeneratedAt),
    // Daftar jenis dokumen yang SUDAH diupload kontak ini -- lihat catatan
    // di emptyContact() di atas & markDocumentUploaded() di bawah.
    uploadedDocumentTypes: [...uploadedDocumentTypes],
    // Kategori visa tersimpan -- lihat catatan di emptyContact() di atas.
    visaCategory: contact.visaCategory || null,
    phone: contact.phone || null,
    qualifiedAt: contact.qualifiedAt || null,
    bookingPendingEmail: Boolean(contact.bookingPendingEmail),
    insightlyLeadId: contact.insightlyLeadId || null,
    initialAssessment: contact.initialAssessment || null,
  };
}

/** v16: simpan nomor WhatsApp asli pelanggan (digit saja, dengan kode negara). */
export function setContactPhone(jid, phone) {
  const digits = String(phone || "").split("@")[0].split(":")[0].replace(/\D/g, "");
  if (!jid || digits.length < 8) return;
  const contact = loadContact(jid);
  if (contact.phone !== digits) {
    contact.phone = digits;
    saveContact(contact);
  }
}

/** v16: tandai/hapus status "link booking ditahan, menunggu email". */
export function setBookingPendingEmail(jid, pending) {
  if (!jid) return;
  const contact = loadContact(jid);
  if (Boolean(contact.bookingPendingEmail) !== Boolean(pending)) {
    contact.bookingPendingEmail = Boolean(pending);
    saveContact(contact);
  }
}

/**
 * UPDATE 2026-12-01 (v13): simpan kategori visa terakhir yang terdeteksi
 * untuk kontak ini (lihat catatan `visaCategory` di emptyContact()).
 * Dipanggil dari generateAnswer() setiap kali kategori terdeteksi dari
 * pesan/riwayat/hasil screening CV. Kalau pelanggan pindah membahas
 * kategori lain, nilai ini ikut diperbarui ke kategori terbaru.
 */
export function setContactVisaCategory(jid, categoryKey) {
  if (!jid || !categoryKey) return;
  const contact = loadContact(jid);
  if (contact.visaCategory !== categoryKey) {
    contact.visaCategory = categoryKey;
    saveContact(contact);
  }
}

/**
 * Catat bahwa kontak ini SUDAH mengupload file dengan jenis dokumen
 * tertentu (hasil klasifikasi otomatis -- "cv", "passport",
 * "ijazah-sertifikat", "surat-referensi", "dokumen-visa", "ktp", "foto",
 * "lainnya", dst, lihat src/cv-screening.js). Dipanggil dari bot.js setiap
 * kali file diterima dan diklasifikasikan. Disimpan sebagai daftar jenis UNIK
 * (bukan dihitung berapa kali) -- cukup untuk menjawab "sudah pernah kirim
 * jenis dokumen ini atau belum", yang dipakai formatMissingDocumentsForPrompt()
 * di src/answer.js untuk mengingatkan dokumen WAJIB yang masih kurang.
 */
export function markDocumentUploaded(jid, documentType) {
  if (!documentType) return;
  const contact = loadContact(jid);
  if (!Array.isArray(contact.uploadedDocumentTypes)) contact.uploadedDocumentTypes = [];
  if (!contact.uploadedDocumentTypes.includes(documentType)) {
    contact.uploadedDocumentTypes.push(documentType);
    saveContact(contact);
  }
}

/**
 * Tandai kontak ini SUDAH mengirim file CV (dipanggil dari bot.js begitu
 * file CV berhasil diunduh dari WhatsApp -- lihat processCvDocument()).
 * Dicatat permanen supaya gate email+CV WAJIB (Skilled Migration/Employer
 * Sponsored) tetap "ingat" walau bot di-restart atau percakapan berlanjut
 * jauh setelah CV dikirim.
 */
export function markCvReceived(jid) {
  const contact = loadContact(jid);
  if (!contact.cvReceivedAt) {
    contact.cvReceivedAt = new Date().toISOString();
    saveContact(contact);
  }
}

/**
 * Tandai kontak ini SUDAH ditampilkan initial assessment baku (general info +
 * 11 pertanyaan SOP + permintaan dokumen) untuk kategori Working Visa Team
 * (Skilled Migration/Employer Sponsored) -- dipanggil dari generateAnswer()
 * (src/answer.js) begitu balasan yang memuat initial assessment itu akan
 * dikirim. Dicatat PERMANEN per kontak (bukan per-sesi/per-pesan) supaya:
 * (a) initial assessment TIDAK diulang-ulang dari nol tiap kali kontak
 * lanjut chat, dan (b) status ini tetap "ingat" walau bot di-restart.
 * SEKALI true, TIDAK PERNAH di-reset ke false oleh fungsi ini (konsisten
 * dengan markCvReceived() -- status "sudah pernah" bersifat permanen untuk
 * kontak itu, bukan kondisi yang bisa hilang lagi).
 */
export function markWorkingVisaAssessmentAsked(jid) {
  const contact = loadContact(jid);
  if (!contact.workingVisaAssessmentAskedAt) {
    contact.workingVisaAssessmentAskedAt = new Date().toISOString();
    saveContact(contact);
  }
}

/**
 * Tandai kontak ini SUDAH di-generate jadi Lead di Insightly (dipanggil
 * dari generateAnswer() di src/answer.js, SEBELUM proses pembuatan Lead
 * yang sesungguhnya dimulai -- supaya kalau ada beberapa pesan masuk nyaris
 * bersamaan dari kontak yang sama, tidak memicu pembuatan Lead duplikat
 * karena baris ini langsung "mengunci" status begitu keputusan diambil,
 * bukan menunggu panggilan API Insightly selesai dulu). Permanen & SEKALI
 * SAJA per kontak, konsisten dengan pola markCvReceived()/
 * markWorkingVisaAssessmentAsked() di atas.
 */
/**
 * v14: tandai kontak ini QUALIFIED (layak konsultasi) -- dicatat sekali
 * (pertama kali saja), dipakai untuk angka "Qualified" di dashboard.
 */
export function markQualified(jid, reason) {
  if (!jid) return;
  const contact = loadContact(jid);
  if (!contact.qualifiedAt) {
    contact.qualifiedAt = new Date().toISOString();
    contact.qualifiedReason = reason || null;
    saveContact(contact);
  }
}

/** v14: simpan hasil screening CV terakhir (eligible true/false). */
export function setCvScreeningResult(jid, eligible) {
  if (!jid || typeof eligible !== "boolean") return;
  const contact = loadContact(jid);
  if (contact.cvScreeningEligible !== eligible) {
    contact.cvScreeningEligible = eligible;
    saveContact(contact);
  }
}

/** v14: simpan ID Lead Insightly setelah Lead berhasil dibuat. */
export function setInsightlyLeadId(jid, leadId) {
  if (!jid || !leadId) return;
  const contact = loadContact(jid);
  if (String(contact.insightlyLeadId) !== String(leadId)) {
    contact.insightlyLeadId = leadId;
    saveContact(contact);
  }
}

export function updateInitialAssessment(jid, updates) {
  if (!jid || !updates || typeof updates !== "object") return null;
  const contact = loadContact(jid);
  const current = contact.initialAssessment || {};
  const next = { ...current, ...updates };
  if (JSON.stringify(current) !== JSON.stringify(next)) {
    contact.initialAssessment = next;
    saveContact(contact);
  }
  return next;
}

export function markLeadGenerated(jid) {
  const contact = loadContact(jid);
  if (!contact.leadGeneratedAt) {
    contact.leadGeneratedAt = new Date().toISOString();
    saveContact(contact);
  }
}

/**
 * Ambil riwayat percakapan PENUH (sampai MAX_STORED_MESSAGES pesan
 * terakhir, BUKAN cuma MAX_CONTEXT_MESSAGES yang dikirim ke Claude
 * tiap balasan) untuk kontak ini -- dipakai khusus untuk meringkas
 * "keseluruhan diskusi" saat generate Lead ke Insightly (lihat
 * summarizeConversationForLead() di src/answer.js), supaya ringkasannya
 * benar-benar mencakup seluruh percakapan yang tersimpan, bukan cuma 12
 * pesan context window terakhir.
 */
export function getFullConversationForLead(jid) {
  const contact = loadContact(jid);
  return {
    name: contact.name,
    email: contact.email,
    messages: contact.messages.map((m) => ({ role: m.role, content: m.content })),
  };
}

/**
 * Simpan alamat email pelanggan (dipanggil dari bot.js begitu bot mendeteksi
 * pola email di pesan pelanggan). Kalau kontak sudah punya email tersimpan,
 * TIDAK ditimpa oleh email baru secara diam-diam kecuali memang berbeda --
 * supaya konsisten dengan alamat yang sudah dipakai tim untuk kontak ini.
 */
export function setContactEmail(jid, email) {
  const trimmed = (email || "").trim();
  if (!trimmed) return;
  const contact = loadContact(jid);
  if (contact.email !== trimmed) {
    contact.email = trimmed;
    saveContact(contact);
  }
}

/**
 * Catat nama pengirim (mis. dari pushName WhatsApp) kalau belum ada atau
 * berubah, dan simpan satu putaran percakapan (pesan user + balasan bot).
 */
export function recordExchange(jid, { name, userMessage, botReply }) {
  const contact = loadContact(jid);
  const now = new Date().toISOString();

  if (name && name.trim() && name.trim() !== contact.name) {
    contact.name = name.trim();
  }
  if (!contact.firstSeenAt) contact.firstSeenAt = now;
  contact.lastSeenAt = now;

  if (!Number.isInteger(contact.userMessageCount)) {
    contact.userMessageCount = contact.messages.filter((m) => m.role === "user").length;
  }
  contact.userMessageCount += 1;
  contact.messages.push({ role: "user", content: userMessage, at: now });
  contact.messages.push({ role: "assistant", content: botReply, at: now });
  while (contact.messages.length > MAX_STORED_MESSAGES) contact.messages.shift();

  saveContact(contact);
}

/** Catat pesan keluar yang dikirim manual dari perangkat WhatsApp tertaut. */
export function recordAssistantMessage(jid, text) {
  const content = String(text || "").trim();
  if (!jid || !content) return;
  const contact = loadContact(jid);
  if (!contact.firstSeenAt && contact.messages.length === 0) return;
  const last = contact.messages[contact.messages.length - 1];
  if (last?.role === "assistant" && last.content === content) return;
  const now = new Date().toISOString();
  if (!contact.firstSeenAt) contact.firstSeenAt = now;
  contact.lastSeenAt = now;
  contact.messages.push({ role: "assistant", content, at: now });
  while (contact.messages.length > MAX_STORED_MESSAGES) contact.messages.shift();
  saveContact(contact);
}

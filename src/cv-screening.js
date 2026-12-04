// Ekstraksi teks CV (PDF/DOCX) dan screening otomatis terhadap kriteria
// visa kerja (skilled migration & employer sponsored) pakai Claude.
//
// PENTING: hasil screening ini HANYA saringan awal otomatis, BUKAN
// keputusan final RMA. Tujuannya supaya bot bisa memberi respons awal yang
// lebih relevan (menawarkan konsultasi kalau CV terlihat sesuai, atau
// menahan diri dan bilang "tim kami cek dulu" kalau belum jelas) --
// keputusan eligibility SEBENARNYA tetap di tangan RMA saat konsultasi.
// Lihat data/cv-screening-criteria.json untuk kriteria yang dipakai (dan
// catatan bahwa kriteria ini disusun sendiri, belum dikalibrasi dari
// contoh CV asli tim ONEderland).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Anthropic from "@anthropic-ai/sdk";
import mammoth from "mammoth";
// Catatan: sempat dicoba pakai paket "pdf-parse" untuk ekstraksi teks PDF,
// tapi library itu membawa versi pdf.js yang SANGAT LAMA (v1.10.100,
// bertahun-tahun tidak update) dan gagal total ("bad XRef entry") pada PDF
// valid yang dites (dicek dengan qpdf --check, PDF-nya sendiri tidak
// rusak). Diganti pakai "pdfjs-dist" langsung (versi resmi Mozilla, jauh
// lebih terawat) supaya lebih tahan terhadap berbagai PDF hasil export CV
// dari Word/Canva/dll di dunia nyata.
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MODEL = process.env.CLAUDE_MODEL || "claude-haiku-4-5-20251001";
const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

const CV_CRITERIA = JSON.parse(
  fs.readFileSync(path.join(__dirname, "../data/cv-screening-criteria.json"), "utf-8")
);

/**
 * Ekstrak teks polos dari buffer file CV (PDF atau DOCX). Melempar error
 * kalau format tidak didukung atau file gagal diparse (mis. PDF hasil scan
 * gambar tanpa teks/OCR -- itu di luar cakupan, karena pdf-parse cuma baca
 * teks yang memang ada di file, bukan OCR gambar).
 */
export async function extractCvText(buffer, mimeType, fileName = "") {
  const lowerName = fileName.toLowerCase();
  const isPdf = mimeType === "application/pdf" || lowerName.endsWith(".pdf");
  const isDocx =
    mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    lowerName.endsWith(".docx");

  if (isPdf) {
    const loadingTask = getDocument({ data: new Uint8Array(buffer) });
    const pdf = await loadingTask.promise;
    let text = "";
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      text += content.items.map((item) => item.str).join(" ") + "\n";
    }
    return text.trim();
  }

  if (isDocx) {
    const result = await mammoth.extractRawText({ buffer });
    return (result.value || "").trim();
  }

  throw new Error(
    `Format file tidak didukung untuk ekstraksi teks (mimeType=${mimeType}, fileName=${fileName}). Cuma PDF dan DOCX (.docx) yang didukung saat ini.`
  );
}

export function isSupportedCvFile(mimeType, fileName = "") {
  const lowerName = fileName.toLowerCase();
  const isPdf = mimeType === "application/pdf" || lowerName.endsWith(".pdf");
  const isDocx =
    mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    lowerName.endsWith(".docx");
  return isPdf || isDocx;
}

// UPDATE 2026-11-26: sebelumnya file SELAIN PDF/DOCX (mis. foto KTP/paspor
// yang dikirim sebagai file, bukan hanya PDF/Word) langsung DITOLAK bot
// (dibalas "hanya bisa baca PDF/Word, kirim ulang") SEBELUM sempat
// diupload ke Drive sama sekali -- diminta pemilik bisnis supaya SEMUA
// jenis file diterima & diupload. Untuk gambar (JPG/PNG/WEBP), teks tidak
// bisa diekstrak (bukan OCR), jadi dianalisa lewat Claude VISION (lihat
// classifyDocumentTypeFromImage di bawah) alih-alih ekstraksi teks.
export function isImageFile(mimeType, fileName = "") {
  const lowerName = fileName.toLowerCase();
  const isJpeg =
    mimeType === "image/jpeg" || mimeType === "image/jpg" || lowerName.endsWith(".jpg") || lowerName.endsWith(".jpeg");
  const isPng = mimeType === "image/png" || lowerName.endsWith(".png");
  const isWebp = mimeType === "image/webp" || lowerName.endsWith(".webp");
  return isJpeg || isPng || isWebp;
}

function formatCriteriaForPrompt(categoryKey) {
  const cat = CV_CRITERIA.categories?.[categoryKey];
  if (!cat) return null;
  const points = (cat.criteria || []).map((c) => `- ${c}`).join("\n");
  const examples = (cat.referenceExampleNotes || [])
    .map((e, i) => `Contoh referensi ${i + 1} (dari kandidat yang tim ONEderland nilai eligible sebelumnya): ${e}`)
    .join("\n");
  // UPDATE 2026-11-24: kriteria umum RESMI dari SOP tim GSM/Working Visa
  // Team (data/assessment-checklists.json -> workingVisaSop.generalCriteria,
  // disalin ke officialGeneralCriteria di sini supaya cv-screening.js tidak
  // perlu ikut membaca assessment-checklists.json) -- ini SUMBER KEBENARAN
  // UTAMA, ditampilkan DULU sebelum kriteria spesifik kategori (yang masih
  // disusun sendiri & belum dikalibrasi dari contoh CV asli tim).
  const generalCriteria = CV_CRITERIA.officialGeneralCriteria || [];
  const generalCriteriaText = generalCriteria.length
    ? `Kriteria UMUM RESMI dari SOP tim (berlaku untuk semua visa kerja):\n${generalCriteria
        .map((c) => `- ${c}`)
        .join("\n")}\n\n`
    : "";
  // UPDATE 2026-11-24: catatan kalibrasi dari 3 contoh CV nyata yang
  // dikonfirmasi tim GSM sebagai "eligible untuk lanjut ke sesi
  // konsultasi" -- lihat _catatanEligibilityKonsultasi di
  // cv-screening-criteria.json untuk detail lengkapnya. Intinya: tim TIDAK
  // menolak CV hanya karena satu poin kriteria umum (usia/pendidikan
  // formal) tidak diketahui/tidak terpenuhi sempurna -- penilaian real
  // mereka lebih holistik. Catatan ini WAJIB disertakan di prompt supaya
  // Claude tidak menilai CV secara checklist mekanis.
  const calibrationNote = CV_CRITERIA._catatanEligibilityKonsultasi
    ? `CATATAN KALIBRASI PENTING (dari contoh CV nyata yang dikonfirmasi tim): ${CV_CRITERIA._catatanEligibilityKonsultasi}\n\n`
    : "";
  return `${calibrationNote}${generalCriteriaText}Kategori: ${cat.name}\nKriteria TAMBAHAN khusus kategori ini (panduan kuat, BUKAN aturan mutlak, dan BELUM tentu lengkap -- kalau CV tidak cocok 100% dengan salah satu poin, jangan otomatis simpulkan tidak sesuai):\n${points}${
    examples ? `\n\n${examples}` : ""
  }`;
}

// UPDATE 2026-11-24: sebelumnya SEMUA file PDF/Word yang dikirim pelanggan
// langsung dianggap CV dan di-screenCv() apa adanya -- kalau pelanggan
// (sengaja atau tidak) kirim file lain (paspor, ijazah, dokumen random),
// file itu tetap "dinilai" seolah-olah CV dan bisa dapat hasil ngaco
// (mis. "eligible: false" padahal memang bukan CV sama sekali). Diminta
// pemilik bisnis supaya setiap file DIANALISA/diklasifikasi dulu jenisnya
// SEBELUM discreening sebagai CV -- file TETAP diupload ke folder Drive
// client tersebut apapun jenisnya (itu tidak berubah, lihat bot.js), tapi
// skor eligibility CV hanya dihitung kalau memang benar-benar CV.
/**
 * @param {string} text teks hasil ekstraksi otomatis dari file yang dikirim
 * @returns {Promise<{isCv: boolean, documentType: string, reasoning: string}>}
 */
export async function classifyDocumentType(text) {
  const prompt = `Ini teks hasil ekstraksi otomatis dari sebuah file yang dikirim calon klien agen migrasi visa Australia lewat WhatsApp:

"""
${text.slice(0, 4000)}
"""

Tentukan jenis dokumen ini. Jawab HANYA dengan JSON valid (tanpa markdown code fence, tanpa teks lain), persis format ini:
{"isCv": true/false, "documentType": "cv" | "passport" | "ijazah-sertifikat" | "surat-referensi" | "dokumen-visa" | "lainnya", "reasoning": "alasan singkat 1 kalimat"}

"isCv" true HANYA kalau ini benar-benar CV/resume (riwayat kerja/pendidikan/kualifikasi seseorang untuk melamar kerja/migrasi). Dokumen lain seperti paspor, ijazah/sertifikat tunggal, surat referensi, atau dokumen visa/imigrasi BUKAN CV walau terkait proses visa.`;

  try {
    const response = await anthropic.messages.create({
      model: MODEL,
      max_tokens: 150,
      messages: [{ role: "user", content: prompt }],
    });
    const responseText = response.content
      .filter((b) => b.type === "text")
      .map((b) => b.text)
      .join("\n")
      .trim();
    const jsonMatch = responseText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error(`Respons Claude tidak mengandung JSON yang valid: ${responseText}`);
    const parsed = JSON.parse(jsonMatch[0]);
    return {
      isCv: Boolean(parsed.isCv),
      documentType: parsed.documentType || "lainnya",
      reasoning: parsed.reasoning || "(tidak ada alasan diberikan)",
    };
  } catch (err) {
    console.error("[cv-screening] Gagal klasifikasi jenis dokumen:", err.message);
    // Gagal aman: kalau klasifikasi error, ANGGAP SAJA CV (perilaku lama)
    // supaya pelanggan yang benar-benar kirim CV tidak kehilangan screening
    // cuma gara-gara klasifikasi awal ini gagal teknis.
    return { isCv: true, documentType: "cv", reasoning: `Klasifikasi gagal (${err.message}), default dianggap CV.` };
  }
}

// UPDATE 2026-11-26: versi classifyDocumentType() KHUSUS untuk gambar
// (JPG/PNG/WEBP) -- dikirim langsung ke Claude sebagai gambar (vision),
// BUKAN teks hasil ekstraksi, karena gambar (mis. foto KTP/paspor) tidak
// punya teks yang bisa diekstrak biasa. "isCv" SELALU false untuk gambar
// tunggal (CV tidak masuk akal berupa satu foto), tapi documentType tetap
// coba dikenali (ktp, passport, foto biasa, dll) supaya nama file & balasan
// bot tetap relevan.
/**
 * @param {Buffer} buffer isi file gambar
 * @param {string} mimeType mime type gambar (image/jpeg, image/png, image/webp)
 * @returns {Promise<{isCv: boolean, documentType: string, reasoning: string}>}
 */
export async function classifyDocumentTypeFromImage(buffer, mimeType) {
  const normalizedMime = mimeType === "image/jpg" ? "image/jpeg" : mimeType || "image/jpeg";
  const base64 = buffer.toString("base64");

  const prompt = `Ini sebuah gambar/foto file yang dikirim calon klien agen migrasi visa Australia lewat WhatsApp. Lihat gambarnya dan tentukan jenis dokumen/isinya.

Jawab HANYA dengan JSON valid (tanpa markdown code fence, tanpa teks lain), persis format ini:
{"isCv": false, "documentType": "ktp" | "passport" | "ijazah-sertifikat" | "surat-referensi" | "dokumen-visa" | "foto" | "lainnya", "reasoning": "alasan singkat 1 kalimat"}

Gunakan "ktp" kalau ini kartu identitas (KTP Indonesia atau kartu ID negara lain), "passport" kalau ini halaman paspor, "foto" kalau ini foto biasa/selfie/foto profil/pemandangan (bukan dokumen resmi), dan jenis lain sesuai isi gambar. "isCv" SELALU false untuk gambar tunggal seperti ini.`;

  try {
    const response = await anthropic.messages.create({
      model: MODEL,
      max_tokens: 150,
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: normalizedMime, data: base64 } },
            { type: "text", text: prompt },
          ],
        },
      ],
    });
    const responseText = response.content
      .filter((b) => b.type === "text")
      .map((b) => b.text)
      .join("\n")
      .trim();
    const jsonMatch = responseText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error(`Respons Claude tidak mengandung JSON yang valid: ${responseText}`);
    const parsed = JSON.parse(jsonMatch[0]);
    return {
      isCv: false,
      documentType: parsed.documentType || "lainnya",
      reasoning: parsed.reasoning || "(tidak ada alasan diberikan)",
    };
  } catch (err) {
    console.error("[cv-screening] Gagal klasifikasi gambar:", err.message);
    // Gagal aman: kalau klasifikasi gambar error, tetap anggap "lainnya"
    // (BUKAN CV) -- gambar tunggal memang tidak pernah dianggap CV.
    return { isCv: false, documentType: "lainnya", reasoning: `Klasifikasi gambar gagal (${err.message}).` };
  }
}

// UPDATE 2026-11-27: sebelumnya PDF hasil scan/foto (tanpa teks digital --
// pdfjs cuma baca teks yang memang ADA di file, bukan OCR gambar) langsung
// "menyerah" total: tidak dianalisa sama sekali, cuma diupload apa adanya
// dengan nama generik. Diminta pemilik bisnis supaya tetap dicoba dianalisa
// kalau memungkinkan -- PDF dikirim LANGSUNG ke Claude sebagai dokumen
// (vision/OCR bawaan model, BUKAN ekstraksi teks biasa) supaya tetap bisa
// dikenali jenisnya, dan kalau ternyata CV, isinya ditranskrip supaya tetap
// bisa discreening seperti CV berteks biasa.
/**
 * @param {Buffer} buffer isi file PDF (hasil scan/foto, teks tidak terbaca pdfjs)
 * @returns {Promise<{isCv: boolean, documentType: string, reasoning: string, extractedText: string|null}>}
 */
export async function analyzeScannedPdf(buffer) {
  const base64 = buffer.toString("base64");

  const prompt = `Ini file PDF (kemungkinan hasil scan/foto, tanpa teks digital) yang dikirim calon klien agen migrasi visa Australia lewat WhatsApp. Lihat isinya langsung.

Jawab HANYA dengan JSON valid (tanpa markdown code fence, tanpa teks lain), persis format ini:
{"isCv": true/false, "documentType": "cv" | "passport" | "ktp" | "ijazah-sertifikat" | "surat-referensi" | "dokumen-visa" | "lainnya", "reasoning": "alasan singkat 1 kalimat", "extractedText": "transkrip isi dokumen dalam teks biasa, atau null"}

"isCv" true HANYA kalau ini benar-benar CV/resume (riwayat kerja/pendidikan/kualifikasi seseorang). Kalau "isCv" true, ISI "extractedText" dengan transkrip/ringkasan tertulis dari informasi penting di CV ini (nama, pendidikan, pengalaman kerja, kualifikasi) dalam bentuk teks biasa yang bisa dibaca lebih lanjut -- transkrip SEBAIK yang bisa kamu baca dari gambarnya, tidak perlu sempurna. Kalau "isCv" false ATAU kamu benar-benar tidak bisa membaca isinya sama sekali (mis. halaman kosong/buram total), set "extractedText": null.`;

  try {
    const response = await anthropic.messages.create({
      model: MODEL,
      max_tokens: 1500,
      messages: [
        {
          role: "user",
          content: [
            { type: "document", source: { type: "base64", media_type: "application/pdf", data: base64 } },
            { type: "text", text: prompt },
          ],
        },
      ],
    });
    const responseText = response.content
      .filter((b) => b.type === "text")
      .map((b) => b.text)
      .join("\n")
      .trim();
    const jsonMatch = responseText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error(`Respons Claude tidak mengandung JSON yang valid: ${responseText}`);
    const parsed = JSON.parse(jsonMatch[0]);
    return {
      isCv: Boolean(parsed.isCv),
      documentType: parsed.documentType || "lainnya",
      reasoning: parsed.reasoning || "(tidak ada alasan diberikan)",
      extractedText: typeof parsed.extractedText === "string" ? parsed.extractedText : null,
    };
  } catch (err) {
    console.error("[cv-screening] Gagal analisa PDF hasil scan:", err.message);
    // Gagal aman: kalau analisa visual PDF ini JUGA gagal (mis. model tidak
    // mendukung input dokumen PDF, atau error API), anggap tidak bisa
    // dianalisa sama sekali -- pemanggil (bot.js) akan tetap upload file
    // apa adanya dengan nama generik & balasan generik, tidak sampai bikin
    // proses berhenti/pelanggan tidak dibalas.
    return { isCv: false, documentType: "lainnya", reasoning: `Analisa visual gagal (${err.message}).`, extractedText: null };
  }
}

/**
 * @param {string} cvText teks CV yang sudah diekstrak
 * @param {string} categoryKey "skilled-migration" atau "employer-sponsored"
 * @returns {Promise<{eligible: boolean, confidence: "tinggi"|"sedang"|"rendah", reasoning: string}>}
 */
export async function screenCv(cvText, categoryKey) {
  const criteriaText =
    formatCriteriaForPrompt(categoryKey) || formatCriteriaForPrompt("skilled-migration");

  const prompt = `Kamu membantu tim agen migrasi visa Australia melakukan SARINGAN AWAL (bukan keputusan final) terhadap CV calon klien untuk visa kerja/skilled migration.

${criteriaText}

CV kandidat (teks hasil ekstraksi otomatis, mungkin ada noise formatting):
"""
${cvText.slice(0, 12000)}
"""

Tugasmu: nilai apakah profil CV ini SECARA UMUM cukup menjanjikan untuk LANJUT KE SESI KONSULTASI (bukan menilai apakah visa pasti granted -- itu keputusan RMA, dan bukan checklist mekanis per poin). Nilai secara HOLISTIK: kecocokan occupation, kualitas & relevansi pengalaman kerja, kualifikasi pendukung yang relevan, dan sinyal kesiapan kandidat (CV jelas/terorganisir, referensi yang bisa dihubungi, dsb) -- lihat juga CATATAN KALIBRASI di atas kalau ada. INI BUKAN keputusan eligibility resmi -- cuma saringan awal supaya tim tahu mana yang perlu diprioritaskan untuk konsultasi.

Jawab HANYA dengan JSON valid (tanpa markdown code fence, tanpa teks lain di luar JSON), persis format ini:
{"eligible": true/false, "confidence": "tinggi"/"sedang"/"rendah", "reasoning": "alasan singkat 1-2 kalimat, bahasa Indonesia, untuk konsumsi internal tim (BUKAN untuk pelanggan)"}

Kalau CV terlalu tipis/tidak jelas untuk dinilai (mis. teks kosong/rusak/kelihatannya bukan CV sama sekali), set "eligible": false dan jelaskan itu di reasoning.`;

  try {
    const response = await anthropic.messages.create({
      model: MODEL,
      max_tokens: 300,
      messages: [{ role: "user", content: prompt }],
    });
    const text = response.content
      .filter((b) => b.type === "text")
      .map((b) => b.text)
      .join("\n")
      .trim();
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error(`Respons Claude tidak mengandung JSON yang valid: ${text}`);
    const parsed = JSON.parse(jsonMatch[0]);
    return {
      eligible: Boolean(parsed.eligible),
      confidence: parsed.confidence || "sedang",
      reasoning: parsed.reasoning || "(tidak ada alasan diberikan)",
    };
  } catch (err) {
    console.error("[cv-screening] Gagal screening CV:", err.message);
    // Gagal aman: kalau proses screening error (mis. API bermasalah / respons
    // tidak terduga), JANGAN klaim eligible -- bot tetap kasih respons aman
    // "tim akan cek lebih lanjut" (lihat formatCvScreeningForPrompt di
    // answer.js), bukan menjanjikan konsultasi berdasarkan data yang error.
    return {
      eligible: false,
      confidence: "rendah",
      reasoning: `Screening otomatis gagal karena error teknis (${err.message}) -- perlu dicek manual.`,
    };
  }
}

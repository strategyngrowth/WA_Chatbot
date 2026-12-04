// Integrasi Google Drive untuk menyimpan file CV/dokumen yang dikirim
// pelanggan lewat WhatsApp -- satu folder per kontak, di dalam satu folder
// induk yang ditentukan lewat GOOGLE_DRIVE_CV_PARENT_FOLDER_ID.
//
// UPDATE 2026-11-24 -- PENTING, pelajaran dari bug "folder ada, file selalu
// kosong" yang dilaporkan user: Service Account (cara lama) BISA bikin
// folder (folder tidak makan kuota penyimpanan), TAPI TIDAK BISA upload isi
// file ke akun Gmail BIASA (bukan Google Workspace/Shared Drive) -- Service
// Account memang TIDAK PUNYA kuota penyimpanan sendiri di luar Shared
// Drive, ini keterbatasan resmi dari Google, bukan bug di kode ini. Karena
// akun Drive ONEderland ("cloudmyserver@gmail.com") adalah Gmail biasa
// (bukan Workspace), solusinya DIGANTI ke OAuth (login sebagai akun Gmail
// asli itu sendiri), yang punya kuota 15GB normal. Cara setup OAuth ini ada
// di README bagian "Upload & screening CV otomatis" (jalankan
// `npm run drive:auth` sekali untuk dapat GOOGLE_OAUTH_REFRESH_TOKEN).
//
// Service Account (GOOGLE_SERVICE_ACCOUNT_KEY_PATH) TETAP didukung sebagai
// fallback kalau suatu saat akun Drive-nya upgrade ke Google Workspace +
// Shared Drive (di situ Service Account baru benar-benar bisa upload file).

import fs from "node:fs";
import { Readable } from "node:stream";
import { google } from "googleapis";

const KEY_PATH = process.env.GOOGLE_SERVICE_ACCOUNT_KEY_PATH || "";
const PARENT_FOLDER_ID = process.env.GOOGLE_DRIVE_CV_PARENT_FOLDER_ID || "";
const OAUTH_CLIENT_ID = process.env.GOOGLE_OAUTH_CLIENT_ID || "";
const OAUTH_CLIENT_SECRET = process.env.GOOGLE_OAUTH_CLIENT_SECRET || "";
const OAUTH_REFRESH_TOKEN = process.env.GOOGLE_OAUTH_REFRESH_TOKEN || "";

function hasOAuthCreds() {
  return Boolean(OAUTH_CLIENT_ID && OAUTH_CLIENT_SECRET && OAUTH_REFRESH_TOKEN);
}

let driveClient = null;

function getDriveClient() {
  if (driveClient) return driveClient;

  // Prioritaskan OAuth (akun Gmail asli, ADA kuota penyimpanan) di atas
  // Service Account (TIDAK ADA kuota penyimpanan di Gmail biasa).
  if (hasOAuthCreds()) {
    const oauth2Client = new google.auth.OAuth2(OAUTH_CLIENT_ID, OAUTH_CLIENT_SECRET);
    oauth2Client.setCredentials({ refresh_token: OAUTH_REFRESH_TOKEN });
    driveClient = google.drive({ version: "v3", auth: oauth2Client });
    return driveClient;
  }

  if (!KEY_PATH || !fs.existsSync(KEY_PATH)) {
    throw new Error(
      `Google Drive belum dikonfigurasi dengan benar. Isi GOOGLE_OAUTH_CLIENT_ID/GOOGLE_OAUTH_CLIENT_SECRET/GOOGLE_OAUTH_REFRESH_TOKEN di .env (lihat README, jalankan "npm run drive:auth" sekali) -- atau GOOGLE_SERVICE_ACCOUNT_KEY_PATH="${KEY_PATH}" kalau memang pakai Google Workspace + Shared Drive.`
    );
  }

  // Fallback Service Account (lihat catatan di atas -- hanya benar-benar
  // bisa upload FILE kalau folder induknya ada di Shared Drive/Workspace).
  const credentials = JSON.parse(fs.readFileSync(KEY_PATH, "utf-8"));
  const auth = new google.auth.JWT({
    email: credentials.client_email,
    key: credentials.private_key,
    scopes: ["https://www.googleapis.com/auth/drive"],
  });
  driveClient = google.drive({ version: "v3", auth });
  return driveClient;
}

export function isDriveConfigured() {
  return Boolean(PARENT_FOLDER_ID) && (hasOAuthCreds() || Boolean(KEY_PATH));
}

// Nama folder per kontak dibuat dari nama profil WhatsApp (kalau ada) +
// nomor WhatsApp (jid) supaya tim gampang mengenali folder mana punya siapa
// langsung dari tampilan Drive. Karakter yang tidak aman untuk nama folder
// dibuang.
//
// UPDATE 2026-11-26: urutan dibalik jadi "Nama - Nomor" (sebelumnya
// "Nomor - Nama", diminta pemilik bisnis).
function buildContactFolderName(jid, pushName) {
  const phoneNumber = (jid || "").split("@")[0];
  const safeName = (pushName || "").replace(/[\\/:*?"<>|]/g, "").trim();
  return safeName ? `${safeName} - ${phoneNumber}` : phoneNumber;
}

async function findOrCreateContactFolder(drive, jid, pushName) {
  const folderName = buildContactFolderName(jid, pushName);
  const phoneNumber = (jid || "").split("@")[0];

  // UPDATE 2026-11-26: dicari berdasarkan NOMOR TELEPON ada di dalam nama
  // folder (bukan cocok PERSIS nama lengkapnya) -- nomor adalah satu-
  // satunya bagian yang pasti unik & stabil per kontak. Ini supaya folder
  // kontak LAMA yang sudah ada (dibuat sebelum urutan nama dibalik, format
  // "Nomor - Nama") TETAP ketemu & dipakai lagi, tidak bikin folder
  // duplikat baru untuk kontak yang sama persis.
  const escapedPhone = phoneNumber.replace(/'/g, "\\'");
  const query = `name contains '${escapedPhone}' and mimeType = 'application/vnd.google-apps.folder' and '${PARENT_FOLDER_ID}' in parents and trashed = false`;

  const existing = await drive.files.list({
    q: query,
    fields: "files(id, name)",
    spaces: "drive",
  });

  if (existing.data.files && existing.data.files.length > 0) {
    return existing.data.files[0].id;
  }

  const created = await drive.files.create({
    requestBody: {
      name: folderName,
      mimeType: "application/vnd.google-apps.folder",
      parents: [PARENT_FOLDER_ID],
    },
    fields: "id",
  });
  return created.data.id;
}

// UPDATE 2026-11-24: nama file di Drive sekarang mengikuti hasil analisa
// jenis dokumen (diminta pemilik bisnis), bukan lagi timestamp generik --
// "CV_Nama Client.pdf", "Passport_Nama Client.pdf", dst. Kalau tim ONEderland
// menamai sendiri jenis dokumen baru di classifyDocumentType() ke depannya
// (src/cv-screening.js), cukup tambahkan key-nya di map ini juga.
const DOCUMENT_TYPE_LABELS = {
  cv: "CV",
  passport: "Passport",
  ktp: "KTP",
  foto: "Foto",
  "ijazah-sertifikat": "Ijazah-Sertifikat",
  "surat-referensi": "Surat-Referensi",
  "dokumen-visa": "Dokumen-Visa",
  lainnya: "Dokumen",
};

export function labelForDocumentType(documentType) {
  return DOCUMENT_TYPE_LABELS[documentType] || "Dokumen";
}

// Nama client dipakai di nama file (bukan cuma nama folder) -- fallback ke
// nomor WA kalau nama profil WhatsApp tidak ada, konsisten dengan
// buildContactFolderName() di atas. Karakter yang tidak aman untuk nama
// file Drive dibuang.
function safeClientNameForFile(jid, pushName) {
  const phoneNumber = (jid || "").split("@")[0];
  const safeName = (pushName || "").replace(/[\\/:*?"<>|]/g, "").trim();
  return safeName || phoneNumber;
}

function extensionFromFileNameOrMime(fileName, mimeType) {
  const lowerName = (fileName || "").toLowerCase();
  if (lowerName.endsWith(".pdf")) return "pdf";
  if (lowerName.endsWith(".docx")) return "docx";
  if (mimeType === "application/pdf") return "pdf";
  if (mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") return "docx";
  return "dat";
}

/**
 * Upload file (CV atau dokumen lain) ke folder Drive milik kontak ini
 * (dibuat otomatis kalau belum ada), dengan NAMA mengikuti hasil analisa
 * jenis dokumen: "<Jenis>_<Nama Client>.<ext>" (mis. "CV_Budi Santoso.pdf").
 * Kalau sudah ada file dengan nama dasar yang sama di folder itu (pernah
 * upload berkali-kali untuk jenis yang sama), ditambahkan penomoran urut
 * "_2", "_3", dst supaya tidak saling menimpa/ketukar.
 *
 * Melempar error kalau Drive belum dikonfigurasi atau upload gagal --
 * pemanggil (bot.js) HARUS menangkap error ini supaya kegagalan upload
 * Drive tidak menggagalkan screening/balasan ke pelanggan (upload Drive
 * dianggap "nice to have", bukan syarat mutlak bot tetap membalas).
 */
export async function uploadDocumentToDrive({ jid, pushName, buffer, fileName, mimeType, documentType }) {
  if (!isDriveConfigured()) {
    throw new Error(
      "Google Drive belum dikonfigurasi (GOOGLE_SERVICE_ACCOUNT_KEY_PATH / GOOGLE_DRIVE_CV_PARENT_FOLDER_ID kosong di .env)."
    );
  }
  const drive = getDriveClient();
  const folderId = await findOrCreateContactFolder(drive, jid, pushName);

  const label = labelForDocumentType(documentType);
  const clientName = safeClientNameForFile(jid, pushName);
  const ext = extensionFromFileNameOrMime(fileName, mimeType);
  const baseName = `${label}_${clientName}`;

  // Cek dulu berapa file dengan nama dasar yang sama SUDAH ada di folder ini
  // (mis. CV dikirim 2x) -- dipakai untuk penomoran urut 1/2/3 dst, supaya
  // upload berulang untuk jenis dokumen yang sama tidak saling menimpa.
  const escapedBase = baseName.replace(/'/g, "\\'");
  const existing = await drive.files.list({
    q: `'${folderId}' in parents and trashed = false and name contains '${escapedBase}'`,
    fields: "files(id, name)",
    spaces: "drive",
  });
  const existingCount = existing.data.files ? existing.data.files.length : 0;
  const uploadName = existingCount === 0 ? `${baseName}.${ext}` : `${baseName}_${existingCount + 1}.${ext}`;

  const uploaded = await drive.files.create({
    requestBody: {
      name: uploadName,
      parents: [folderId],
    },
    media: {
      mimeType: mimeType || "application/octet-stream",
      body: Readable.from(buffer),
    },
    fields: "id, webViewLink",
  });

  return {
    fileId: uploaded.data.id,
    fileName: uploadName,
    webViewLink: uploaded.data.webViewLink,
    folderId,
  };
}

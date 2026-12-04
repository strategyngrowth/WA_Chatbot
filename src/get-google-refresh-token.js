// Script SEKALI JALAN untuk mendapatkan GOOGLE_OAUTH_REFRESH_TOKEN --
// dijalankan manual lewat "npm run drive:auth", BUKAN dipanggil oleh bot.
//
// Kenapa ini perlu (2026-11-24): upload CV ke Google Drive sebelumnya pakai
// Service Account, yang TERNYATA tidak bisa upload FILE (cuma bisa bikin
// folder) di akun Gmail biasa (bukan Google Workspace + Shared Drive) --
// Service Account tidak punya kuota penyimpanan sendiri di luar Shared
// Drive. Solusinya: login sebagai akun Gmail ASLI (mis. cloudmyserver@gmail.com)
// lewat OAuth, lalu simpan "refresh token"-nya supaya bot bisa upload atas
// nama akun itu terus-menerus tanpa perlu login ulang tiap kali.
//
// CARA PAKAI (lihat juga README bagian "Upload & screening CV otomatis"):
// 1. Bikin OAuth Client ID (tipe "Desktop app") di Google Cloud Console,
//    untuk project yang SAMA dengan yang dipakai Service Account lama.
// 2. Isi GOOGLE_OAUTH_CLIENT_ID dan GOOGLE_OAUTH_CLIENT_SECRET di .env.
// 3. Jalankan: npm run drive:auth
// 4. Buka link yang muncul di terminal, LOGIN PAKAI AKUN GMAIL yang punya
//    folder "CV Wa Chatbot" (mis. cloudmyserver@gmail.com), klik "Allow".
// 5. Terminal otomatis menampilkan baris GOOGLE_OAUTH_REFRESH_TOKEN=... --
//    copy baris itu ke .env kamu.
// 6. Restart bot. Upload CV sekarang akan jalan atas nama akun Gmail itu
//    (ada kuota penyimpanan 15GB normal), bukan Service Account lagi.

import "dotenv/config";
import { google } from "googleapis";
import http from "node:http";
import { URL } from "node:url";

const CLIENT_ID = process.env.GOOGLE_OAUTH_CLIENT_ID || "";
const CLIENT_SECRET = process.env.GOOGLE_OAUTH_CLIENT_SECRET || "";
const PORT = 53682;
const REDIRECT_URI = `http://localhost:${PORT}`;

if (!CLIENT_ID || !CLIENT_SECRET) {
  console.error(
    "Isi dulu GOOGLE_OAUTH_CLIENT_ID dan GOOGLE_OAUTH_CLIENT_SECRET di .env sebelum menjalankan script ini (lihat README untuk cara bikin OAuth Client ID di Google Cloud Console)."
  );
  process.exit(1);
}

const oauth2Client = new google.auth.OAuth2(CLIENT_ID, CLIENT_SECRET, REDIRECT_URI);

const authUrl = oauth2Client.generateAuthUrl({
  access_type: "offline",
  prompt: "consent", // paksa tampilkan layar consent lagi supaya PASTI dapat refresh_token (bukan cuma access_token)
  scope: ["https://www.googleapis.com/auth/drive"],
});

console.log("\n=== Setup Google Drive OAuth (sekali jalan) ===\n");
console.log("1. Buka link ini di browser, LOGIN PAKAI AKUN GMAIL yang punya folder Drive CV-nya:\n");
console.log(authUrl);
console.log("\n2. Klik \"Allow\" / \"Izinkan\" -- browser akan redirect ke localhost dan proses ini otomatis lanjut.\n");

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, REDIRECT_URI);
    const code = url.searchParams.get("code");
    if (!code) {
      res.end("Tidak ada kode otorisasi ditemukan di URL ini. Coba ulangi dari langkah 1.");
      return;
    }
    res.end("Berhasil! Kamu bisa menutup tab ini dan kembali ke terminal.");
    server.close();

    const { tokens } = await oauth2Client.getToken(code);
    if (!tokens.refresh_token) {
      console.error(
        "\nGoogle TIDAK memberi refresh_token kali ini -- biasanya karena akun ini SUDAH PERNAH mengizinkan aplikasi ini sebelumnya. " +
          "Buka https://myaccount.google.com/permissions, cabut akses aplikasi ini (cari nama OAuth Client ID kamu), lalu jalankan ulang script ini dari awal."
      );
      process.exit(1);
    }

    console.log("\n=== BERHASIL ===");
    console.log("Copy baris ini ke file .env kamu (ganti yang lama kalau sudah ada):\n");
    console.log(`GOOGLE_OAUTH_REFRESH_TOKEN=${tokens.refresh_token}\n`);
    console.log("Setelah itu restart bot -- upload CV akan pakai akun Gmail ini (ada kuota penyimpanan).\n");
    process.exit(0);
  } catch (err) {
    console.error("\nGagal menukar kode otorisasi:", err.message);
    try {
      res.end("Gagal, lihat terminal untuk detail error.");
    } catch {
      // non-kritikal
    }
    server.close();
    process.exit(1);
  }
});

server.listen(PORT, () => {});

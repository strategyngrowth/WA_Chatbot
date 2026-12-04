// UPDATE 2026-12-01 (v15): tambalan kecil untuk Baileys 6.7.x supaya pairing
// WhatsApp baru tidak ditolak dengan kode 405 ("Connection Failure").
//
// Latar belakang: sejak awal 2026 WhatsApp menolak pairing perangkat BARU
// dari klien yang mengaku "Platform WEB" -- identitas yang dikirim Baileys
// 6.7.x (lib/Utils/validate-connection.js). Perbaikan yang dilaporkan berhasil
// oleh pengguna Baileys lain (Juli 2026): kirim "Platform MACOS". Sesi yang
// SUDAH tersambung tidak terpengaruh; masalah ini baru terasa saat folder
// auth_session kosong dan bot harus scan QR ulang.
//
// Dikontrol lewat .env:  WA_PLATFORM=MACOS (default) | WEB (= kembali ke asli)
// Dijalankan otomatis oleh src/main.js setiap bot start (npm start & pm2),
// dan bisa manual: npm run patch:baileys. Aman dijalankan berkali-kali.
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);

export function patchBaileys({ quiet = false } = {}) {
  const wanted = (process.env.WA_PLATFORM || "MACOS").toUpperCase();
  if (!["MACOS", "WEB"].includes(wanted)) {
    console.warn(`[patch-baileys] WA_PLATFORM="${wanted}" tidak dikenal -- pakai MACOS atau WEB. Tidak ada yang diubah.`);
    return null;
  }
  let pkgDir;
  try {
    pkgDir = path.dirname(require.resolve("@whiskeysockets/baileys/package.json"));
  } catch {
    console.warn("[patch-baileys] Paket @whiskeysockets/baileys belum terpasang -- jalankan npm install dulu.");
    return null;
  }
  const file = path.join(pkgDir, "lib", "Utils", "validate-connection.js");
  if (!fs.existsSync(file)) {
    console.warn(`[patch-baileys] File ${file} tidak ditemukan (versi Baileys berbeda?) -- tidak ada yang diubah.`);
    return null;
  }
  const src = fs.readFileSync(file, "utf-8");
  const re = /platform: proto\.ClientPayload\.UserAgent\.Platform\.(WEB|MACOS),/;
  const m = src.match(re);
  if (!m) {
    console.warn("[patch-baileys] Baris platform tidak ditemukan di validate-connection.js -- versi Baileys mungkin sudah berubah, tidak ada yang diubah.");
    return null;
  }
  if (m[1] !== wanted) {
    fs.writeFileSync(file, src.replace(re, `platform: proto.ClientPayload.UserAgent.Platform.${wanted},`), "utf-8");
    console.log(`[patch-baileys] Platform Baileys diubah: ${m[1]} -> ${wanted}.`);
  } else if (!quiet) {
    console.log(`[patch-baileys] Platform Baileys sudah ${wanted} (tidak ada perubahan).`);
  }
  return wanted;
}

// Windows: huruf besar/kecil path bisa beda ("c:\\server" vs "C:\\Server").
const norm = (p) => (process.platform === "win32" ? path.resolve(p).toLowerCase() : path.resolve(p));
const isDirectRun = Boolean(process.argv[1]) && norm(process.argv[1]) === norm(fileURLToPath(import.meta.url));
if (isDirectRun) patchBaileys();

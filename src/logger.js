// Logger sederhana: mencetak ke terminal SAMA PERSIS seperti sebelumnya
// (supaya tampilannya tidak berubah saat bot dijalankan manual), DAN
// sekaligus menyimpan salinannya ke file log harian di folder logs/ —
// supaya ada riwayat yang bisa dicek kapan saja (kapan bot terakhir
// online, pesan apa saja yang masuk/keluar, error apa yang pernah
// terjadi) — termasuk saat bot dijalankan di background lewat pm2, yang
// terminalnya tidak selalu ada yang lihat langsung.
//
// File log dirotasi per hari (logs/bot-YYYY-MM-DD.log, format JSON per
// baris) dan file yang lebih tua dari LOG_RETENTION_DAYS hari otomatis
// dihapus setiap kali bot start, supaya folder logs/ tidak menumpuk tanpa
// batas selama bertahun-tahun.

import fs from "node:fs";
import path from "node:path";

const LOG_DIR = path.join(process.cwd(), "logs");
const LOG_RETENTION_DAYS = parseInt(process.env.LOG_RETENTION_DAYS || "30", 10);
// Jaring pengaman (2026-09-16, lihat catatan panjang di safeConsole() di
// bawah): kalau file log harian sampai melebihi ukuran ini, penulisan ke
// file DIHENTIKAN untuk hari itu (bukan dihapus/dirotasi paksa, supaya
// baris-baris sebelumnya tetap ada untuk investigasi) — supaya bug/loop
// APAPUN yang menyebabkan log membanjir tidak sampai menghabiskan seluruh
// disk komputer seperti yang pernah terjadi (file sampai 9,5 GB dalam 1
// hari, akibat loop EPIPE tak berhenti — lihat safeConsole()).
const MAX_LOG_FILE_BYTES = parseInt(
  process.env.LOG_MAX_FILE_BYTES || String(200 * 1024 * 1024), // 200 MB
  10
);
// Nama file yang sedang "dibekukan" (sudah kena batas ukuran hari ini) —
// supaya kita tidak perlu fs.statSync() berulang-ulang begitu sekali sudah
// tahu file ini penuh.
let pausedLogFile = null;

function ensureLogDir() {
  if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true });
}

function currentLogFile() {
  const today = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
  return path.join(LOG_DIR, `bot-${today}.log`);
}

// Bungkus console.log/console.warn/console.error supaya kalau PENULISAN KE
// TERMINAL ITU SENDIRI gagal (mis. "EPIPE: broken pipe" — terjadi kalau
// jendela/tab terminal yang menjalankan bot tertutup atau pipa output-nya
// terputus sementara proses Node tetap hidup di belakang), kegagalan itu
// DIABAIKAN DIAM-DIAM, TIDAK dicoba di-console.error() lagi di sini.
//
// ⚠️ PENTING (root cause bug 2026-09-16, jangan diulang): sebelumnya,
// kegagalan console.error() di dalam handler uncaughtException/
// unhandledRejection (bot.js) dianggap sebagai exception BARU, yang
// memicu handler yang SAMA lagi, yang mencoba console.error() lagi, gagal
// lagi dengan error yang SAMA (EPIPE) — jadi LOOP TAK BERHENTI, ribuan kali
// per detik, masing-masing sempat menulis satu baris ke file log sebelum
// gagal lagi. Ini yang membuat file log membengkak sampai 9,5 GB dalam 1
// hari. Akar masalahnya BUKAN fitur CV atau kode lain yang baru
// ditambahkan — murni bug di penanganan error logger ini sendiri, sudah
// ada sejak awal proyek, baru ketahuan sekarang.
function safeConsole(consoleFn, ...args) {
  try {
    consoleFn(...args);
  } catch {
    // SENGAJA diam total di sini -- JANGAN panggil console.error/console.log
    // apapun di dalam catch ini, itu persis penyebab loop di atas.
  }
}

function writeLine(level, message) {
  try {
    ensureLogDir();
    const file = currentLogFile();
    if (pausedLogFile === file) return; // sudah kena batas ukuran hari ini

    try {
      const stat = fs.statSync(file);
      if (stat.size > MAX_LOG_FILE_BYTES) {
        pausedLogFile = file;
        safeConsole(
          console.error,
          `[logger] File log ${file} melebihi batas aman (${MAX_LOG_FILE_BYTES} byte) -- penulisan ke file log DIHENTIKAN untuk hari ini supaya tidak menghabiskan disk. Ini kemungkinan tanda ada loop error yang tidak berhenti-henti -- cek proses bot (mis. lewat Task Manager) & pertimbangkan restart kalau bot terasa tidak responsif.`
        );
        return;
      }
    } catch {
      // file belum ada / gagal stat -- lanjut coba tulis seperti biasa
    }

    const line = JSON.stringify({
      time: new Date().toISOString(),
      level,
      message: typeof message === "string" ? message : String(message),
    });
    fs.appendFileSync(file, line + "\n");
  } catch (err) {
    // Gagal menulis file log TIDAK BOLEH ikut mematikan bot — cukup
    // dicoba dicetak ke terminal (lewat safeConsole, supaya kalau INI juga
    // gagal, tidak ikut memicu loop yang sama).
    safeConsole(console.error, "[logger] Gagal menulis ke file log:", err.message);
  }
}

/**
 * Hapus file log yang sudah lebih tua dari LOG_RETENTION_DAYS hari.
 * Dipanggil sekali saat bot start.
 */
function pruneOldLogs() {
  try {
    ensureLogDir();
    const cutoff = Date.now() - LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000;
    for (const file of fs.readdirSync(LOG_DIR)) {
      if (!file.startsWith("bot-") || !file.endsWith(".log")) continue;
      const fullPath = path.join(LOG_DIR, file);
      const stat = fs.statSync(fullPath);
      if (stat.mtimeMs < cutoff) fs.unlinkSync(fullPath);
    }
  } catch (err) {
    console.error("[logger] Gagal membersihkan log lama:", err.message);
  }
}

function log(message) {
  safeConsole(console.log, message);
  writeLine("info", message);
}

function warn(message) {
  safeConsole(console.warn, message);
  writeLine("warn", message);
}

function error(message, err) {
  if (err) {
    safeConsole(console.error, message, err);
    writeLine("error", `${message} ${err.stack || err.message || err}`);
  } else {
    safeConsole(console.error, message);
    writeLine("error", message);
  }
}

export const logger = { log, warn, error, pruneOldLogs };

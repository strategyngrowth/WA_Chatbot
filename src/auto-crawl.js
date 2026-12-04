// Penjadwal crawl ulang otomatis — supaya knowledge base (data/knowledge_base.json)
// tetap mengikuti perubahan konten di website, tanpa perlu menjalankan
// "npm run crawl" secara manual setiap kali ada update.
//
// Cara kerja: selama bot berjalan (npm start), fungsi startAutoCrawlSchedule()
// mengecek setiap menit apakah sudah waktunya crawl ulang (jam yang diatur di
// .env, default 03:00 waktu lokal komputer Anda), lalu menjalankan
// `node src/crawler.js <url>` sebagai proses terpisah. Begitu selesai, bot
// otomatis memakai data terbaru (retrieval.js sudah mendeteksi perubahan file
// lewat mtime, tidak perlu restart bot).
//
// Ini SENGAJA tidak memakai library cron tambahan (spy npm install ekstra)
// — cukup dicek tiap menit, cukup akurat untuk kebutuhan crawl harian/mingguan.

import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CRAWLER_PATH = path.join(__dirname, "crawler.js");
const PROJECT_ROOT = path.join(__dirname, "..");

const ENABLED = (process.env.AUTO_CRAWL_ENABLED || "false").toLowerCase() === "true";
const CRAWL_URL = process.env.AUTO_CRAWL_URL || "https://www.onederland.com.au";
const CRAWL_HOUR = clampHour(parseInt(process.env.AUTO_CRAWL_HOUR ?? "3", 10));
const CRAWL_DEPTH = process.env.AUTO_CRAWL_DEPTH || "3";
const CRAWL_MAX = process.env.AUTO_CRAWL_MAX || "150";
const CHECK_INTERVAL_MS = 60 * 1000; // cek tiap menit

function clampHour(h) {
  if (Number.isNaN(h) || h < 0 || h > 23) return 3;
  return h;
}

let lastRunDateKey = null; // "YYYY-MM-DD" — supaya tidak crawl berkali-kali di jam yang sama
let isCrawling = false;
let scheduleStarted = false; // startBot() bisa dipanggil ulang tiap kali WhatsApp reconnect — jaga supaya jadwal cuma dipasang sekali

function todayKey(d) {
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function runCrawlOnce() {
  if (isCrawling) return;
  isCrawling = true;
  console.log(`[auto-crawl] Memulai crawl ulang terjadwal: ${CRAWL_URL}`);

  const child = spawn(
    process.execPath, // node
    [CRAWLER_PATH, CRAWL_URL, `--depth=${CRAWL_DEPTH}`, `--max=${CRAWL_MAX}`],
    { cwd: PROJECT_ROOT, stdio: ["ignore", "pipe", "pipe"] }
  );

  child.stdout.on("data", (chunk) => process.stdout.write(`[auto-crawl] ${chunk}`));
  child.stderr.on("data", (chunk) => process.stderr.write(`[auto-crawl] ${chunk}`));

  child.on("close", (code) => {
    isCrawling = false;
    if (code === 0) {
      console.log("[auto-crawl] Crawl ulang terjadwal selesai — knowledge base sudah diperbarui.");
    } else {
      console.error(`[auto-crawl] Crawl ulang terjadwal gagal (exit code ${code}). Knowledge base LAMA tetap dipakai (tidak ada yang rusak).`);
    }
  });

  child.on("error", (err) => {
    isCrawling = false;
    console.error("[auto-crawl] Gagal menjalankan proses crawler:", err.message);
  });
}

/**
 * Mulai penjadwalan crawl ulang otomatis. Tidak melakukan apa-apa kalau
 * AUTO_CRAWL_ENABLED bukan "true" di .env.
 */
export function startAutoCrawlSchedule() {
  if (!ENABLED || scheduleStarted) return;
  scheduleStarted = true;

  console.log(
    `[auto-crawl] Aktif — crawl ulang terjadwal tiap hari jam ${String(CRAWL_HOUR).padStart(2, "0")}:00 (waktu komputer ini), sumber: ${CRAWL_URL}`
  );

  setInterval(() => {
    const now = new Date();
    const key = todayKey(now);
    if (now.getHours() === CRAWL_HOUR && lastRunDateKey !== key) {
      lastRunDateKey = key;
      runCrawlOnce();
    }
  }, CHECK_INTERVAL_MS);
}

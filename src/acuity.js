// Integrasi Acuity Scheduling: mengambil jadwal kosong tiap RMA (Registered
// Migration Agent) secara real-time, supaya bot bisa menyarankan slot
// konsultasi konkret ke pelanggan.
//
// Catatan penting: appointment type di Acuity terikat ke calendar tertentu
// (tidak semua tipe tersedia untuk semua RMA), jadi setiap RMA di
// data/rma-directory.json punya `appointmentTypeId` masing-masing (bukan
// satu ID global untuk semua). `ACUITY_APPOINTMENT_TYPE_ID` di .env dipakai
// sebagai fallback kalau satu RMA belum diisi appointmentTypeId-nya.
//
// Dokumentasi API Acuity: https://developers.acuityscheduling.com/reference

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RMA_DIRECTORY_PATH = path.join(__dirname, "..", "data", "rma-directory.json");

const USER_ID = process.env.ACUITY_USER_ID;
const API_KEY = process.env.ACUITY_API_KEY;
// Subdomain booking publik Acuity Anda (dari https://onederland.as.me/...).
// Format ini tidak butuh owner ID sama sekali — cocok dipakai di mode
// jembatan Zapier maupun mode langsung.
const SCHEDULING_SUBDOMAIN = process.env.ACUITY_SCHEDULING_SUBDOMAIN || "onederland";
// Fallback kalau salah satu RMA di rma-directory.json belum diisi appointmentTypeId sendiri.
const DEFAULT_APPOINTMENT_TYPE_ID = process.env.ACUITY_APPOINTMENT_TYPE_ID;
const TIMEZONE = process.env.ACUITY_TIMEZONE || "Australia/Perth";
const LOOKAHEAD_DAYS = 21; // seberapa jauh ke depan dicari slot kosongnya
const CACHE_TTL_MS = 10 * 60 * 1000; // 10 menit, biar tidak membanjiri API Acuity

// --- Jalur alternatif: jembatan lewat Zapier ---
// Dipakai kalau akun Acuity tidak punya akses API langsung (bukan paket
// Powerhouse), tapi koneksi Acuity di Zapier tetap bisa menarik data lewat
// integrasi resminya. Lihat README bagian 5b untuk cara membangun Zap-nya.
// Kalau ACUITY_ZAPIER_WEBHOOK_URL + ACUITY_ZAPIER_STORAGE_SECRET diisi,
// jalur ini dipakai dan ACUITY_USER_ID/ACUITY_API_KEY tidak dibutuhkan sama
// sekali.
//
// Catatan arsitektur: action "Respond to Webhook" tidak tersedia di semua
// akun Zapier, jadi Zap tidak membalas langsung ke bot. Sebagai gantinya,
// Zap MENULIS hasilnya ke "Storage by Zapier" (kotak penyimpanan
// key-value sederhana bawaan Zapier), dan bot memanggil webhook untuk
// MEMICU Zap-nya lalu mengecek ("polling") Storage tadi sampai hasilnya
// muncul (maksimal ~15 detik).
const ZAPIER_WEBHOOK_URL = process.env.ACUITY_ZAPIER_WEBHOOK_URL;
const ZAPIER_STORAGE_SECRET = process.env.ACUITY_ZAPIER_STORAGE_SECRET;
const USE_ZAPIER_BRIDGE = Boolean(ZAPIER_WEBHOOK_URL && ZAPIER_STORAGE_SECRET);
const STORAGE_API_BASE = "https://store.zapier.com/api/records";
const STORAGE_POLL_INTERVAL_MS = 1500;
// Zap yang jalan sungguhan (bukan lewat tombol "Test" di editor Zapier) bisa
// butuh lebih lama untuk selesai — apalagi kalau ada beberapa RMA yang
// dicek hampir bersamaan (satu pesan pelanggan bisa memicu 5 Zap run
// sekaligus, dan akun Zapier tertentu membatasi berapa banyak yang boleh
// jalan paralel, sisanya masuk antrean). 30 detik kadang belum cukup,
// dinaikkan jadi 2 menit.
const STORAGE_POLL_TIMEOUT_MS = 120000;
// Timeout lebih pendek khusus untuk permintaan TANGGAL SPESIFIK (lihat
// callZapierBridge) — supaya kalau fitur ini belum diaktifkan di Zap
// (README 5c), pelanggan tidak menunggu sampai 2 menit penuh untuk
// akhirnya dapat fallback link.
const REQUESTED_DATE_POLL_TIMEOUT_MS = 20000;

export function isAcuityConfigured() {
  return USE_ZAPIER_BRIDGE || Boolean(USER_ID && API_KEY);
}

function authHeader() {
  const token = Buffer.from(`${USER_ID}:${API_KEY}`).toString("base64");
  return { Authorization: `Basic ${token}` };
}

async function acuityGet(pathAndQuery) {
  const res = await fetch(`https://acuityscheduling.com/api/v1${pathAndQuery}`, {
    headers: authHeader(),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Acuity API ${res.status}: ${body.slice(0, 200)}`);
  }
  return res.json();
}

// Kunci penyimpanan di Storage by Zapier untuk satu kombinasi calendar +
// appointment type + bulan (maks 32 karakter di Storage by Zapier — kombinasi
// ini biasanya sekitar 25 karakter, masih aman).
function storageKeyFor(calendarId, appointmentTypeId, month) {
  return `${calendarId}_${appointmentTypeId}_${month}`;
}

// PENTING (ditemukan lewat debugging langsung dengan user): endpoint
// "ambil SATU key" Storage by Zapier (`?secret=...&key=...`) TERBUKTI tidak
// bisa diandalkan — sering balas kosong walau datanya sebenarnya sudah
// tersimpan (dibuktikan dengan endpoint "ambil SEMUA record" yang tetap
// menunjukkan datanya ada, dengan format key yang sama persis). Jadi bot
// sekarang SELALU ambil semua record sekaligus, lalu mencari key-nya
// sendiri dari situ — ini yang sudah terbukti bekerja.
//
// Karena getRmaAvailability() mengecek 5 RMA sekaligus secara paralel,
// tiap RMA polling tiap 1.5 detik akan memanggil fungsi ini di waktu yang
// hampir bersamaan — supaya tidak memanggil endpoint "ambil semua" 5x
// tiap putaran, hasilnya di-cache sangat singkat (1 detik) dan dibagi
// (dedupe) antar pemanggilan yang tumpang tindih.
let allRecordsCache = { at: 0, data: null };
let allRecordsInFlight = null;
let loggedStorageDiagnostics = false; // supaya isi record dicetak sekali saja per siklus, bukan tiap poll

async function fetchAllRecords() {
  const now = Date.now();
  if (allRecordsCache.data && now - allRecordsCache.at < 1000) {
    return allRecordsCache.data;
  }
  if (allRecordsInFlight) return allRecordsInFlight;

  allRecordsInFlight = (async () => {
    try {
      const url = `${STORAGE_API_BASE}?secret=${encodeURIComponent(ZAPIER_STORAGE_SECRET)}`;
      const res = await fetch(url);
      if (!res.ok) {
        const body = await res.text().catch(() => "");
        throw new Error(`Storage by Zapier menolak permintaan baca (HTTP ${res.status}): ${body.slice(0, 300)}`);
      }
      const data = await res.json().catch(() => ({}));
      allRecordsCache = { at: Date.now(), data };
      if (!loggedStorageDiagnostics) {
        loggedStorageDiagnostics = true;
        // Dicetak sebagai JSON.stringify (bukan cuma jumlahnya) supaya
        // kelihatan kalau ada karakter tersembunyi di key (mis. spasi di
        // depan) yang bikin key tidak cocok persis dengan yang dicari bot.
        console.log(`[acuity] Key yang tersimpan di Storage by Zapier saat ini:`, JSON.stringify(Object.keys(data || {})));
      }
      return data;
    } finally {
      allRecordsInFlight = null;
    }
  })();

  return allRecordsInFlight;
}

async function readFromStorage(key) {
  const data = await fetchAllRecords();
  if (!data) return null;
  if (data[key]) return data[key];
  // Fallback toleran: kalau Zapier menyimpan key dengan karakter tak
  // terlihat di sekitarnya (mis. spasi di depan, dari field "Key" di step
  // Storage by Zapier yang tidak dibangun 100% dari chip murni), pencarian
  // exact-match di atas akan selalu gagal walau datanya sebenarnya ada.
  // Di sini dicoba lagi dengan membandingkan versi yang sudah di-trim.
  const target = key.trim();
  for (const rawKey of Object.keys(data)) {
    if (rawKey.trim() === target) return data[rawKey];
  }
  return null;
}

// Picu Zap yang bertindak sebagai jembatan ke Acuity (lihat README 5b) lalu
// tunggu ("poll") hasilnya muncul di Storage by Zapier — karena action
// "Respond to Webhook" tidak tersedia untuk membalas langsung.
// Zap menulis value berupa string JSON: {"date":"YYYY-MM-DD"|null,"timesJson":[...]}
//
// `requestedDate` (opsional): kalau diisi, pelanggan minta TANGGAL SPESIFIK
// (bukan "tanggal terdekat"). Field ini dikirim ke Zap supaya step "Code by
// Zapier" (langkah 3) bisa memakai tanggal itu langsung alih-alih mencari
// tanggal terdekat — LIAT README bagian 5c untuk cara mengaktifkan ini di
// Zap Anda (perlu sedikit penyesuaian di step 3). Kalau Zap belum
// disesuaikan, field ini akan diabaikan oleh Zap dan hasilnya tetap
// "tanggal terdekat" seperti biasa (fitur tanggal spesifik belum aktif).
async function callZapierBridge({ calendarId, appointmentTypeId, month, requestedDate }) {
  const key = requestedDate
    ? storageKeyForDate(calendarId, appointmentTypeId, requestedDate)
    : storageKeyFor(calendarId, appointmentTypeId, month);

  await fetch(ZAPIER_WEBHOOK_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      calendarId,
      appointmentTypeId,
      month,
      requestedDate: requestedDate || "",
      timezone: TIMEZONE,
      storageKey: key,
    }),
  }).catch((err) => {
    throw new Error(`Gagal memicu Zap: ${err.message}`);
  });

  const startedAt = Date.now();
  // Untuk permintaan TANGGAL SPESIFIK, timeout-nya sengaja jauh lebih
  // pendek (bukan 2 menit): sampai step 3 Zap disesuaikan (README 5c) untuk
  // memakai requestedDate, Zap tidak akan pernah menulis ke key "_r" ini
  // sama sekali — daripada pelanggan menunggu sampai 2 menit penuh cuma
  // untuk berakhir di fallback link, gagalnya dipercepat.
  const deadline = startedAt + (requestedDate ? REQUESTED_DATE_POLL_TIMEOUT_MS : STORAGE_POLL_TIMEOUT_MS);
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, STORAGE_POLL_INTERVAL_MS));
    const raw = await readFromStorage(key).catch((err) => {
      console.error(`[acuity] Gagal baca Storage by Zapier untuk key "${key}":`, err.message);
      return null;
    });
    if (raw) {
      console.log(`[acuity] Dapat hasil dari Storage untuk key "${key}" setelah ${Date.now() - startedAt}ms`);
      try {
        return JSON.parse(raw);
      } catch (err) {
        // PENTING: sebelumnya kegagalan parse di sini DIAM-DIAM dianggap
        // sama dengan "timeout" (return null) tanpa log apapun — jadi kalau
        // Zap menulis value yang bentuknya tidak valid JSON, bot akan
        // bilang "data tidak tersedia" tanpa jejak sama sekali kenapa.
        // Sekarang dicetak jelas isi mentahnya supaya kelihatan.
        console.error(
          `[acuity] Value untuk key "${key}" ditemukan tapi GAGAL di-parse sebagai JSON (${err.message}). Isi mentahnya: ${String(raw).slice(0, 300)}`
        );
        return null;
      }
    }
  }
  // Timeout — Zap belum sempat menulis hasilnya (mis. Acuity/Zapier lambat,
  // atau ada masalah lain seperti Store Secret di .env tidak cocok dengan
  // yang dipakai di step "Storage by Zapier" pada Zap Anda).
  console.error(
    `[acuity] Timeout menunggu key "${key}" muncul di Storage by Zapier setelah ${Date.now() - startedAt}ms${
      requestedDate ? " (permintaan tanggal spesifik — pastikan Zap sudah disesuaikan, lihat README 5c)" : ""
    }`
  );
  return null;
}

export async function listCalendars() {
  return acuityGet("/calendars");
}

export async function listAppointmentTypes() {
  return acuityGet("/appointment-types");
}

function loadRmaDirectory() {
  try {
    const raw = fs.readFileSync(RMA_DIRECTORY_PATH, "utf-8");
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

function todayPlus(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10); // YYYY-MM-DD
}

function monthOf(dateStr) {
  return dateStr.slice(0, 7); // YYYY-MM
}

// Kunci Storage khusus untuk permintaan TANGGAL SPESIFIK (bukan "tanggal
// terdekat") — dibedakan dari storageKeyFor() di atas supaya tidak
// bentrok/tertumpuk dengan hasil pencarian "tanggal terdekat" untuk
// calendar+appointment type yang sama di bulan yang sama.
function storageKeyForDate(calendarId, appointmentTypeId, date) {
  // Suffix "_r" (bukan "_req", supaya tetap muat di bawah 32 karakter untuk
  // calendarId/appointmentTypeId 8 digit + tanggal 10 karakter).
  return `${calendarId}_${appointmentTypeId}_${date}_r`;
}

// Satu panggilan ke Zap (lewat callZapierBridge) sudah mengembalikan tanggal
// terdekat SEKALIGUS daftar jamnya untuk bulan itu, jadi hasilnya disimpan
// sebentar per calendarId+appointmentTypeId+month supaya
// findNextAvailableDate() dan findAvailableTimes() tidak perlu memanggil Zap
// dua kali secara terpisah.
const bridgeResultCache = new Map(); // key -> { date, times }

// Zapier kadang membungkus nilai yang disisipkan sebagai chip di dalam
// field teks dengan tanda kurung siku tambahan (mis. "[2026-09-04]" atau
// array bersarang [[{...}]]) — kuirk cara ia merender referensi antar step.
// Dua fungsi ini "membuka bungkus" itu supaya data tetap terbaca benar
// walau formatnya sedikit meleset dari yang diharapkan.
function unwrapNestedArray(value) {
  let v = value;
  while (Array.isArray(v) && v.length === 1 && Array.isArray(v[0])) {
    v = v[0];
  }
  return v;
}

function extractDate(raw) {
  if (!raw) return null;
  const match = String(raw).match(/\d{4}-\d{2}-\d{2}/);
  return match ? match[0] : null;
}

function parseBridgeResult(result) {
  let times = [];
  try {
    // timesJson biasanya sudah berupa array (ditulis langsung oleh Zap),
    // tapi tetap ditangani kalau ternyata datang sebagai string JSON atau
    // array bersarang ekstra.
    const rawTimes = unwrapNestedArray(
      Array.isArray(result?.timesJson) ? result.timesJson : JSON.parse(result?.timesJson || "[]")
    );
    times = (Array.isArray(rawTimes) ? rawTimes : []).map((t) => t.time).filter(Boolean);
  } catch {
    times = [];
  }
  return { date: extractDate(result?.date), times };
}

async function fetchBridgeResult(calendarId, appointmentTypeId, month) {
  const key = `${calendarId}:${appointmentTypeId}:${month}`;
  if (bridgeResultCache.has(key)) return bridgeResultCache.get(key);
  const result = await callZapierBridge({ calendarId, appointmentTypeId, month });
  if (result === null) {
    // Timeout menunggu Zap selesai — ini BUKAN berarti "tidak ada slot
    // kosong", cuma kita belum sempat tahu. Lempar error supaya RMA ini
    // dikeluarkan dari rekomendasi (bukan dilaporkan salah sebagai kosong).
    throw new Error("Timeout menunggu hasil dari Zap (belum sempat dapat data)");
  }
  const parsed = parseBridgeResult(result);
  console.log(`[acuity] Hasil terurai untuk ${key}: date=${parsed.date || "(kosong)"}, ${parsed.times.length} jam`);
  bridgeResultCache.set(key, parsed);
  return parsed;
}

// Sama seperti fetchBridgeResult(), tapi untuk permintaan TANGGAL SPESIFIK
// pelanggan (mis. "ada slot tanggal 20 September?") — bukan "tanggal
// terdekat". Lihat catatan requestedDate di callZapierBridge().
async function fetchBridgeResultForDate(calendarId, appointmentTypeId, requestedDate) {
  const key = `${calendarId}:${appointmentTypeId}:req:${requestedDate}`;
  if (bridgeResultCache.has(key)) return bridgeResultCache.get(key);
  const result = await callZapierBridge({
    calendarId,
    appointmentTypeId,
    month: monthOf(requestedDate),
    requestedDate,
  });
  if (result === null) {
    throw new Error("Timeout menunggu hasil dari Zap (belum sempat dapat data)");
  }
  const parsed = parseBridgeResult(result);
  console.log(`[acuity] Hasil terurai (tanggal spesifik) untuk ${key}: date=${parsed.date || "(kosong)"}, ${parsed.times.length} jam`);
  bridgeResultCache.set(key, parsed);
  return parsed;
}

/** Cari tanggal terdekat yang punya slot kosong untuk satu calendar + appointment type. */
async function findNextAvailableDate(calendarId, appointmentTypeId) {
  const monthsToCheck = new Set([monthOf(todayPlus(0)), monthOf(todayPlus(LOOKAHEAD_DAYS))]);
  for (const month of monthsToCheck) {
    if (USE_ZAPIER_BRIDGE) {
      const { date } = await fetchBridgeResult(calendarId, appointmentTypeId, month);
      if (date && date >= todayPlus(0) && date <= todayPlus(LOOKAHEAD_DAYS)) return date;
      continue;
    }
    const dates = await acuityGet(
      `/availability/dates?month=${month}&appointmentTypeID=${appointmentTypeId}&calendarID=${calendarId}&timezone=${encodeURIComponent(TIMEZONE)}`
    );
    const validDates = (dates || [])
      .map((d) => d.date)
      .filter((d) => d >= todayPlus(0) && d <= todayPlus(LOOKAHEAD_DAYS))
      .sort();
    if (validDates.length) return validDates[0];
  }
  return null;
}

async function findAvailableTimes(calendarId, appointmentTypeId, date) {
  if (USE_ZAPIER_BRIDGE) {
    const { times } = await fetchBridgeResult(calendarId, appointmentTypeId, monthOf(date));
    return times;
  }
  const times = await acuityGet(
    `/availability/times?date=${date}&appointmentTypeID=${appointmentTypeId}&calendarID=${calendarId}&timezone=${encodeURIComponent(TIMEZONE)}`
  );
  return (times || []).map((t) => t.time); // ISO datetime string tiap slot
}

function formatTime(isoTime) {
  try {
    return new Date(isoTime).toLocaleString("id-ID", {
      timeZone: TIMEZONE,
      weekday: "short",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return isoTime;
  }
}

// Kalau sudah tahu slot ISO yang mau direkomendasikan, link-nya dibuat
// "pre-filled" ke tanggal & jam itu (parameter `datetime`) — client tinggal
// klik, konfirmasi data diri, dan bayar di halaman Acuity, tanpa perlu
// pilih ulang jadwalnya. Kalau belum ada slot spesifik, link tetap mengarah
// ke kalender RMA yang bersangkutan (client pilih jadwal sendiri).
function bookingUrl(calendarId, appointmentTypeId, isoTime) {
  const base = `https://${SCHEDULING_SUBDOMAIN}.as.me/schedule.php?appointmentType=${appointmentTypeId}&calendarID=${calendarId}`;
  return isoTime ? `${base}&datetime=${encodeURIComponent(isoTime)}` : base;
}

// Di-cache PER kunci "tanggal spesifik yang diminta" (atau "auto" untuk
// pencarian tanggal terdekat biasa) — supaya permintaan tanggal 20 lalu
// tanggal 25 di pesan berikutnya tidak salah pakai cache milik tanggal lain.
const cacheByRequest = new Map(); // key -> { at, data }

/**
 * Ambil slot konsultasi untuk setiap RMA yang terdaftar di
 * data/rma-directory.json (yang sudah punya calendarId + appointmentTypeId).
 *
 * @param {string|null} requestedDate kalau diisi (format "YYYY-MM-DD"),
 *   bot mencari slot pada TANGGAL SPESIFIK itu saja (bukan tanggal
 *   terdekat) — dipakai saat pelanggan menyebutkan tanggal tertentu, mis.
 *   "ada slot tanggal 20 September?". Kosongkan untuk perilaku biasa
 *   (tanggal terdekat).
 *
 * Hasilnya di-cache sebentar per kombinasi request supaya tidak memanggil
 * Acuity/Zapier berkali-kali untuk pesan yang mirip berturut-turut.
 */
export async function getRmaAvailability(requestedDate = null) {
  if (!isAcuityConfigured()) return [];

  const cacheKey = requestedDate || "auto";
  const cached = cacheByRequest.get(cacheKey);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return cached.data;
  }

  bridgeResultCache.clear();
  loggedStorageDiagnostics = false; // supaya diagnosa Storage tercetak lagi tiap siklus baru
  allRecordsCache = { at: 0, data: null }; // jangan pakai cache 1 detik dari siklus sebelumnya
  // RMA butuh calendarId DAN appointmentTypeId (dari field sendiri atau fallback env) untuk bisa dicek.
  const directory = loadRmaDirectory()
    .filter((r) => r.calendarId)
    .map((r) => ({ ...r, appointmentTypeId: r.appointmentTypeId || DEFAULT_APPOINTMENT_TYPE_ID }))
    .filter((r) => r.appointmentTypeId);

  const results = await Promise.all(
    directory.map(async (rma) => {
      try {
        if (requestedDate) {
          // Mode "tanggal spesifik": langsung cek slot di tanggal itu saja,
          // tidak mencari tanggal terdekat lain.
          const times = USE_ZAPIER_BRIDGE
            ? (await fetchBridgeResultForDate(rma.calendarId, rma.appointmentTypeId, requestedDate)).times
            : await findAvailableTimes(rma.calendarId, rma.appointmentTypeId, requestedDate);
          return {
            ...rma,
            requestedDate,
            nextSlot: times[0] ? formatTime(times[0]) : null,
            moreSlotsCount: Math.max(0, times.length - 1),
            bookingUrl: bookingUrl(rma.calendarId, rma.appointmentTypeId, times[0]),
          };
        }

        const date = await findNextAvailableDate(rma.calendarId, rma.appointmentTypeId);
        if (!date) {
          return {
            ...rma,
            nextSlot: null,
            moreSlotsCount: 0,
            bookingUrl: bookingUrl(rma.calendarId, rma.appointmentTypeId),
          };
        }
        const times = await findAvailableTimes(rma.calendarId, rma.appointmentTypeId, date);
        return {
          ...rma,
          nextSlot: times[0] ? formatTime(times[0]) : null,
          moreSlotsCount: Math.max(0, times.length - 1),
          // link langsung ke slot terdekat itu — client tinggal konfirmasi & bayar
          bookingUrl: bookingUrl(rma.calendarId, rma.appointmentTypeId, times[0]),
        };
      } catch (err) {
        console.error(`[acuity] Gagal ambil jadwal untuk ${rma.name}:`, err.message);
        return {
          ...rma,
          requestedDate: requestedDate || undefined,
          nextSlot: null,
          moreSlotsCount: 0,
          bookingUrl: bookingUrl(rma.calendarId, rma.appointmentTypeId),
          error: true,
        };
      }
    })
  );

  cacheByRequest.set(cacheKey, { at: Date.now(), data: results });
  return results;
}

/** Format ringkas untuk disisipkan ke prompt Claude. */
export function formatAvailabilityForPrompt(availability) {
  // RMA yang gagal diambil datanya (error/timeout) DIKELUARKAN sepenuhnya —
  // jangan pernah dilaporkan sebagai "tidak ada slot kosong" padahal kita
  // sebenarnya tidak tahu (bukan hasil pengecekan yang berhasil).
  const usable = availability.filter((r) => !r.error);
  if (!usable.length) return null;

  // Kalau ini hasil pencarian TANGGAL SPESIFIK (bukan tanggal terdekat),
  // kalimatnya dibedakan supaya jujur: "kosong di tanggal itu" BUKAN
  // "benar-benar belum ada slot" (yang sebelumnya menyiratkan seolah RMA-nya
  // memang tidak ada jadwal sama sekali).
  const requestedDate = usable[0]?.requestedDate;

  return usable
    .map((r) => {
      if (r.nextSlot) {
        const more = r.moreSlotsCount > 0 ? ` (+${r.moreSlotsCount} slot lain di hari yang sama)` : "";
        return `- ${r.name}${r.role ? ` — ${r.role}` : ""}: slot terdekat ${r.nextSlot}${more}. Link booking: ${r.bookingUrl}`;
      }
      if (requestedDate) {
        return `- ${r.name}${r.role ? ` — ${r.role}` : ""}: TIDAK ada slot kosong pada tanggal ${requestedDate} (sudah dicek langsung ke sistem jadwal — mungkin perlu tanggal lain). Link booking (client bisa pilih tanggal lain sendiri): ${r.bookingUrl}`;
      }
      return `- ${r.name}${r.role ? ` — ${r.role}` : ""}: benar-benar belum ada slot kosong dalam ${LOOKAHEAD_DAYS} hari ke depan (sudah dicek langsung ke sistem jadwal). Link booking: ${r.bookingUrl}`;
    })
    .join("\n");
}

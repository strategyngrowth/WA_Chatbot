// "Dead man's switch" sederhana: selama bot terhubung ke WhatsApp, kirim
// sinyal "heartbeat" berkala ke webhook Zapier — opsional, kalau
// HEARTBEAT_WEBHOOK_URL tidak diisi di .env, fitur ini otomatis nonaktif
// dan bot tetap jalan normal seperti biasa tanpa fitur ini.
//
// KENAPA LEWAT ZAPIER, BUKAN DICEK DARI DALAM BOT SENDIRI?
// Kalau komputer tempat bot ini jalan MATI TOTAL (listrik padam) atau
// internetnya putus total, TIDAK ADA proses apapun di komputer itu yang
// bisa mendeteksi atau melaporkan kejadian itu — semuanya, termasuk bot
// ini, ikut mati/tidak bisa terhubung ke mana-mana. Satu-satunya cara
// mendeteksi "bot ini sudah lama tidak memberi kabar" adalah dari LUAR
// komputer ini. Makanya dipakai Zapier (jalan di server Zapier, bukan di
// komputer ini): bot rutin "lapor sehat" ke Zapier selama hidup, dan Zap
// terpisah yang jalan terus-menerus di cloud Zapier (lihat README bagian
// 6) akan curiga & mengirim notifikasi begitu laporan itu berhenti datang
// lebih dari beberapa menit — persis pola "dead man's switch" pada
// umumnya (dipakai juga di kereta, alat berat, dsb).

const HEARTBEAT_WEBHOOK_URL = process.env.HEARTBEAT_WEBHOOK_URL || "";
const HEARTBEAT_INTERVAL_MINUTES = parseFloat(process.env.HEARTBEAT_INTERVAL_MINUTES || "2");

let intervalHandle = null;
let startedAt = null;

export function isHeartbeatConfigured() {
  return Boolean(HEARTBEAT_WEBHOOK_URL);
}

async function sendHeartbeat(status, logger) {
  if (!isHeartbeatConfigured()) return;
  try {
    const res = await fetch(HEARTBEAT_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        status, // "online"
        timestamp: new Date().toISOString(),
        uptimeSeconds: startedAt ? Math.round((Date.now() - startedAt) / 1000) : 0,
      }),
    });
    if (!res.ok) {
      logger.warn(`[heartbeat] Kirim heartbeat gagal, status HTTP ${res.status}`);
    }
  } catch (err) {
    // Kalau internet mati, fetch ini yang pertama gagal — itu justru
    // SESUAI HARAPAN (artinya Zapier juga tidak menerima heartbeat, dan
    // Zap monitor akan otomatis mengirim notifikasi "bot offline" setelah
    // beberapa menit tanpa laporan). Cukup dicatat, jangan sampai bikin
    // bot berhenti/crash gara-gara ini.
    logger.warn(`[heartbeat] Kirim heartbeat gagal (kemungkinan internet terputus): ${err.message}`);
  }
}

/**
 * Mulai kirim heartbeat berkala. Panggil sekali saat koneksi WhatsApp
 * berhasil terbuka ("connection.update" → connection === "open").
 */
export function startHeartbeat(logger) {
  if (!isHeartbeatConfigured()) return;
  if (intervalHandle) return; // sudah jalan, jangan dobel
  startedAt = startedAt || Date.now();
  sendHeartbeat("online", logger); // langsung kirim satu kali begitu terhubung
  intervalHandle = setInterval(
    () => sendHeartbeat("online", logger),
    HEARTBEAT_INTERVAL_MINUTES * 60 * 1000
  );
}

/**
 * Hentikan heartbeat berkala (dipanggil saat koneksi WhatsApp terputus).
 * SENGAJA tidak mengirim sinyal apapun ke Zapier saat berhenti — diamnya
 * heartbeat itu sendiri yang jadi sinyal ke Zap monitor bahwa bot sedang
 * bermasalah, begitu tidak ada laporan baru dalam beberapa menit.
 */
export function stopHeartbeat() {
  if (intervalHandle) {
    clearInterval(intervalHandle);
    intervalHandle = null;
  }
}

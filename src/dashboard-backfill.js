// Kirim SEMUA kontak yang sudah ada di data/conversations ke database
// dashboard (sekali jalan). Pakai setelah DASHBOARD_DATABASE_URL diisi di
// .env, supaya angka "chat masuk" di dashboard ikut menghitung kontak lama:
//
//   npm run dashboard:sync
//
// Aman dijalankan berkali-kali (data kontak yang sama cuma diperbarui).
import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isDashboardSyncConfigured, syncAllContacts, closeDashboardSync } from "./dashboard-sync.js";
import { detectVisaCategory } from "./answer.js";

// Kontak lama (sebelum v13) belum punya visaCategory tersimpan -- tebak dari
// pesan pelanggan, mulai dari yang terbaru (sama seperti logika di answer.js).
function enrich(contact) {
  if (contact.visaCategory) return contact;
  const msgs = contact.messages || [];
  for (let i = msgs.length - 1; i >= 0; i--) {
    if (msgs[i].role !== "user") continue;
    const found = detectVisaCategory(msgs[i].content || "");
    if (found) return { ...contact, visaCategory: found };
  }
  return contact;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));

if (!isDashboardSyncConfigured()) {
  console.error("DASHBOARD_DATABASE_URL belum diisi di .env -- isi dulu (lihat README bagian v14).");
  process.exit(1);
}

const result = await syncAllContacts(path.join(__dirname, "..", "data", "conversations"), enrich);
console.log(`Selesai: ${result.ok} dari ${result.total} kontak terkirim ke dashboard${result.failed ? `, ${result.failed} gagal (lihat error di atas)` : ""}.`);
await closeDashboardSync();

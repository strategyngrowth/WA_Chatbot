// Script bantu, jalankan sekali untuk melihat daftar calendar (staff/RMA) dan
// appointment type yang ada di akun Acuity Scheduling Anda, lengkap dengan
// ID-nya masing-masing — dipakai untuk mengisi data/rma-directory.json dan
// ACUITY_APPOINTMENT_TYPE_ID di .env.
//
// Jalankan:  npm run acuity:list

import "dotenv/config";
import { listCalendars, listAppointmentTypes } from "./acuity.js";

async function main() {
  if (!process.env.ACUITY_USER_ID || !process.env.ACUITY_API_KEY) {
    console.error(
      "ACUITY_USER_ID dan/atau ACUITY_API_KEY belum diisi di .env. Isi dulu sebelum menjalankan script ini."
    );
    process.exit(1);
  }

  console.log("=== Calendar (staff / RMA) di akun Acuity Anda ===");
  try {
    const calendars = await listCalendars();
    if (!calendars.length) {
      console.log("(tidak ada calendar ditemukan)");
    }
    for (const c of calendars) {
      console.log(`- ${c.name}  ->  calendarId: ${c.id}`);
    }
  } catch (err) {
    console.error("Gagal ambil daftar calendar:", err.message);
  }

  console.log("\n=== Appointment Type di akun Acuity Anda ===");
  try {
    const types = await listAppointmentTypes();
    if (!types.length) {
      console.log("(tidak ada appointment type ditemukan)");
    }
    for (const t of types) {
      console.log(`- ${t.name}  ->  appointmentTypeID: ${t.id}  (durasi ${t.duration} menit)`);
    }
  } catch (err) {
    console.error("Gagal ambil daftar appointment type:", err.message);
  }

  console.log(
    "\nLangkah selanjutnya:\n" +
      "1. Salin ID appointment type yang sesuai untuk 'konsultasi' ke ACUITY_APPOINTMENT_TYPE_ID di .env\n" +
      "2. Cocokkan nama calendar di atas dengan nama RMA di data/rma-directory.json, lalu isi field calendarId masing-masing."
  );
}

main();

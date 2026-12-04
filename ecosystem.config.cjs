// Konfigurasi pm2 — supaya bot otomatis di-restart kalau crash, dan
// otomatis jalan lagi saat komputer dinyalakan ulang (lihat README bagian
// "Bot selalu online" untuk langkah setup lengkapnya).
//
// PENTING: pertama kali jalan (atau setelah folder auth_session/ dihapus),
// bot butuh scan QR code lewat terminal interaktif — jalankan dulu dengan
// "npm start" biasa sampai berhasil terhubung, BARU pindah ke pm2.
//
// Pakai:
//   pm2 start ecosystem.config.cjs
//   pm2 save
//   pm2 status
//   pm2 logs wa-chatbot
//   pm2 restart wa-chatbot
//   pm2 stop wa-chatbot

module.exports = {
  apps: [
    {
      name: "wa-chatbot",
      script: "src/main.js", // v15: jalankan tambalan Baileys dulu (lihat src/main.js)
      cwd: __dirname,
      autorestart: true, // restart otomatis kalau proses crash/mati
      max_restarts: 50, // batas restart beruntun sebelum pm2 menyerah (mencegah restart-loop tanpa henti)
      restart_delay: 5000, // tunggu 5 detik sebelum restart, kasih waktu internet/koneksi pulih
      min_uptime: "30s", // dianggap "berhasil jalan" kalau bertahan minimal 30 detik
      out_file: "./logs/pm2-out.log",
      error_file: "./logs/pm2-error.log",
      time: true,
    },
  ],
};

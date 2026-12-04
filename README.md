# Chatbot WhatsApp Auto-Reply (Knowledge Base dari Website)

Bot ini terhubung ke WhatsApp Anda (seperti WhatsApp Web, scan QR) dan otomatis
membalas pesan yang masuk berdasarkan informasi dari website Anda
(`www.onederland.com.au`). Jawaban dibuat oleh Claude, tapi **dibatasi hanya
pada informasi yang benar-benar ada di website** — kalau tidak ada, bot akan
bilang jujur tidak tahu, bukan mengarang jawaban.

Bot juga membalas dengan gaya **natural/humanis** (bukan seperti template
robot), **mengingat percakapan sebelumnya** dengan setiap orang meski bot
di-restart, dan **menyapa pakai nama** pengirim (diambil dari nama profil
WhatsApp mereka) supaya terasa personal. Kalau pelanggan tanya soal
**konsultasi** atau tertarik pada **salah satu jenis visa**, bot otomatis
menyarankan konsultasi dengan salah satu RMA (Registered Migration Agent)
beserta jadwal kosong terdekatnya, diambil langsung dari **Acuity
Scheduling** (opsional, lihat bagian 5).

Cara kerja singkat:
1. **Crawler** (`src/crawler.js`) mengambil seluruh isi website Anda → disimpan di `data/knowledge_base.json`.
2. **Bot** (`src/bot.js`) terhubung ke WhatsApp lewat Baileys. Setiap pesan masuk dicari bagian knowledge base yang paling relevan (`src/retrieval.js`), digabung dengan nama pengirim & riwayat chat sebelumnya (`src/memory.js`), lalu dikirim ke Claude (`src/answer.js`) untuk dibuatkan jawaban yang natural, dan dibalas otomatis ke pengirim.

---

## 1. Persiapan

Jalankan semua ini **di komputer Anda sendiri** (bukan di server pihak ketiga), karena bot perlu tetap menyala selama Anda ingin auto-reply aktif.

Syarat: [Node.js](https://nodejs.org) versi 18 ke atas sudah terpasang.

```bash
cd wa-chatbot
npm install
```

Salin file konfigurasi lalu isi API key Anda:

```bash
cp .env.example .env
```

Buka `.env`, isi minimal:
```
ANTHROPIC_API_KEY=sk-ant-...   # dari https://console.anthropic.com
```

## 2. Bangun / perbarui knowledge base

Project ini sudah berisi **contoh awal** (`data/knowledge_base.json`) dengan 3
halaman utama (beranda, about us, contact us) supaya Anda bisa langsung coba
bot-nya. Untuk mengambil **seluruh isi website** (semua artikel, halaman
layanan, dll), jalankan crawler:

```bash
npm run crawl -- https://www.onederland.com.au
```

Opsi tambahan:
```bash
# atur kedalaman link yang diikuti (default 3) dan jumlah halaman maksimum (default 150)
npm run crawl -- https://www.onederland.com.au --depth=3 --max=200
```

Crawler akan otomatis mengikuti semua link internal (artikel blog, halaman
layanan, contact us, dsb) selama masih di domain yang sama. Jalankan ulang
perintah ini kapan saja website berubah untuk memperbarui pengetahuan bot —
tidak perlu restart bot, file akan otomatis terbaca ulang.

> Catatan: crawler menghormati domain yang sama saja (tidak mengikuti link
> keluar), dan melewati halaman non-HTML (gambar, PDF, dll). Halaman yang
> butuh login tidak akan terbaca.

### 2b. Crawl ulang otomatis (opsional)

Secara default, knowledge base **tidak** otomatis mengikuti perubahan di
website — Anda perlu menjalankan ulang `npm run crawl` sendiri kapan pun ada
update konten. Kalau ingin ini berjalan **otomatis secara berkala** (mis.
tiap malam), aktifkan di `.env`:

```
AUTO_CRAWL_ENABLED=true
AUTO_CRAWL_URL=https://www.onederland.com.au
AUTO_CRAWL_HOUR=3   # jam 3 pagi, waktu komputer tempat bot berjalan
```

Selama bot berjalan (`npm start`), ia akan otomatis menjalankan crawl ulang
setiap hari di jam yang ditentukan, lalu bot langsung memakai data terbaru
tanpa perlu di-restart. Kalau bot mati/tidak berjalan di jam itu (mis.
komputer mati semalaman), crawl-nya otomatis dilewati hari itu — tidak ada
crawl "susulan" mendadak begitu bot dinyalakan lagi, cukup tunggu jadwal
berikutnya (atau jalankan manual `npm run crawl` sekali saja untuk
menyusulkan).

Kalau ini dimatikan (`AUTO_CRAWL_ENABLED=false`, default), tetap jalankan
`npm run crawl` secara manual kapan pun ada update besar di website.

## 3. Jalankan bot

```bash
npm start
```

Sebuah QR code akan muncul di terminal. Buka WhatsApp di HP Anda →
**Pengaturan/Setelan > Perangkat Tertaut (Linked Devices) > Tautkan Perangkat**,
lalu scan QR tersebut. Setelah terhubung, bot akan otomatis membalas setiap
pesan pribadi yang masuk berdasarkan knowledge base.

Sesi login tersimpan di folder `auth_session/` supaya tidak perlu scan ulang
setiap kali menjalankan bot. Untuk logout / ganti nomor, hapus folder
tersebut lalu jalankan `npm start` lagi.

## 4. Konfigurasi opsional (`.env`)

| Variabel | Default | Keterangan |
|---|---|---|
| `ANTHROPIC_API_KEY` | *(wajib diisi)* | API key Claude |
| `CLAUDE_MODEL` | `claude-haiku-4-5-20251001` | Model yang dipakai untuk menjawab. Bisa diganti model lain sesuai kebutuhan/budget — lihat Troubleshooting kalau muncul error "model not found". |
| `BUSINESS_NAME` | `kami` | Nama bisnis, dipakai dalam prompt bot |
| `FALLBACK_MESSAGE` | pesan default | Balasan kalau pertanyaan tidak ada jawabannya |
| `ALLOW_GROUPS` | `false` | Set `true` kalau ingin bot juga membalas di grup WhatsApp |
| `IGNORE_JIDS` | *(kosong)* | Nomor yang diabaikan bot, pisahkan koma |
| `MESSAGE_DEBOUNCE_MS`, `MESSAGE_MAX_WAIT_MS` | `10000`, `120000` | Gabungkan bubble chat berurutan sebelum dibalas — lihat bagian 5i. |
| `ACUITY_USER_ID`, `ACUITY_API_KEY`, `ACUITY_APPOINTMENT_TYPE_ID` | *(kosong = nonaktif)* | Kredensial Acuity Scheduling untuk fitur saran konsultasi RMA — lihat bagian 5. |
| `ACUITY_ZAPIER_WEBHOOK_URL` | *(kosong)* | Alternatif dari `ACUITY_USER_ID`/`ACUITY_API_KEY` kalau akun Acuity bukan paket Powerhouse — lihat bagian 5b. |
| `AUTO_CRAWL_ENABLED`, `AUTO_CRAWL_URL`, `AUTO_CRAWL_HOUR` | `false` | Crawl ulang knowledge base otomatis secara berkala — lihat bagian 2b. |
| `HEARTBEAT_WEBHOOK_URL`, `HEARTBEAT_INTERVAL_MINUTES` | *(kosong = nonaktif)* | Notifikasi lewat Zapier kalau bot offline — lihat bagian 6c. |
| `LOG_RETENTION_DAYS` | `30` | Berapa hari file log (`logs/`) disimpan sebelum dihapus otomatis — lihat bagian 6b. |

## 5. Konsultasi RMA lewat Acuity Scheduling (opsional)

Kalau bagian ini dikonfigurasi, bot akan otomatis menyarankan konsultasi
dengan RMA + jadwal kosong terdekat setiap kali pelanggan menyinggung soal
konsultasi atau tertarik pada salah satu jenis visa (skilled migration,
partner visa, student visa, dst). Kalau tidak dikonfigurasi, bot tetap
berjalan normal tanpa fitur ini.

1. Login ke akun Acuity Anda **sebagai admin/owner akun** (bukan staff biasa —
   menu API kadang tidak tampil untuk role staff), lalu buka:
   ```
   https://secure.acuityscheduling.com/app.php?action=settings&key=api
   ```
   Catat **User ID** dan **API Key** yang tampil di halaman itu.

   > Kami sudah konfirmasi lewat pengecekan terpisah bahwa akun Acuity
   > ONEderland **memang sudah punya akses API aktif** (bukan soal paket
   > berbayar yang belum di-upgrade) — jadi kalau halaman di atas masih tidak
   > kelihatan menu API-nya, kemungkinan besar akun yang dipakai login bukan
   > akun admin/owner utama. Coba login dengan akun pemilik, atau minta
   > rekan tim yang jadi admin akun Acuity untuk membukakan halaman itu dan
   > mengambil User ID + API Key-nya.
2. Isi di `.env`:
   ```
   ACUITY_USER_ID=...
   ACUITY_API_KEY=...
   ```
3. Jalankan script bantu untuk melihat ID calendar (staff/RMA) dan appointment
   type yang ada di akun Anda:
   ```bash
   npm run acuity:list
   ```
   Akun ini ternyata punya **banyak sekali appointment type** (per jenis visa
   × mode konsultasi × harga), dan **setiap appointment type terikat ke
   calendar/RMA tertentu saja** — tidak ada satu ID yang otomatis berlaku
   untuk semua RMA. Karena itu, **tiap RMA punya `appointmentTypeId`
   sendiri-sendiri** di `data/rma-directory.json` (bukan satu
   `ACUITY_APPOINTMENT_TYPE_ID` untuk semua orang).
4. (Opsional) Isi `ACUITY_APPOINTMENT_TYPE_ID` di `.env` sebagai **cadangan**
   — hanya dipakai kalau suatu saat ada RMA baru yang belum diisi
   `appointmentTypeId`-nya sendiri di `data/rma-directory.json`.
5. `data/rma-directory.json` **sudah diisi otomatis** dengan `calendarId` +
   `appointmentTypeId` dari 5 RMA (Indah, Abrar, Nicholas, Flavia, Berta),
   memakai appointment type "General Visa Consultation" (Online, $150,
   60 menit) — jenis konsultasi awal yang paling umum ditawarkan. Kalau ada
   RMA baru, atau ingin ganti ke jenis appointment lain, cari ID-nya lewat
   `npm run acuity:list` (atau minta admin Acuity cek dari dashboard), lalu
   tambahkan manual seperti ini:
   ```json
   { "name": "Nama RMA", "role": "...", "calendarId": 12345678, "appointmentTypeId": 98765432 }
   ```
   RMA yang `calendarId`-nya `null` otomatis dilewati (tidak ditawarkan bot).
6. Restart bot. Tidak perlu scan ulang QR.

> **Catatan teknis:** kredensial `ACUITY_USER_ID` + `ACUITY_API_KEY` di atas
> WAJIB didapat langsung dari akun Acuity Anda sendiri — ini terpisah dari
> koneksi Zapier/aplikasi pihak ketiga lain yang mungkin pernah dipakai tim
> Anda untuk keperluan lain. Bot berjalan sebagai proses mandiri 24 jam di
> komputer Anda, jadi ia perlu API key-nya sendiri untuk bisa terus mengecek
> jadwal tanpa bergantung pada layanan pihak ketiga yang terpisah.

> Jadwal di-cache selama 10 menit per proses supaya tidak membanjiri API
> Acuity dengan permintaan berulang. Zona waktu tampilan jam diatur lewat
> `ACUITY_TIMEZONE` (default `Australia/Perth`).

**Soal booking & pembayaran:** link yang dikirim bot sudah otomatis
"pre-filled" ke tanggal & jam slot yang direkomendasikan (client tinggal
klik, tidak perlu pilih ulang jadwalnya), tapi **konfirmasi data diri dan
pembayaran tetap dilakukan di halaman Acuity**, bukan di dalam chat
WhatsApp. Ini disengaja — menerima data pembayaran lewat chat berisiko dari
sisi keamanan/kepatuhan, sementara Acuity sudah menangani itu dengan aman di
halaman booking resminya.

## 5b. Alternatif: jembatan lewat Zapier (kalau akun bukan paket Powerhouse)

Kalau akun Acuity Anda ternyata **tidak** punya akses API langsung (muncul
error `"API access is only available on Powerhouse plans"` saat coba
langkah 5), Anda tetap bisa mengaktifkan fitur ini **tanpa upgrade paket
Acuity**, selama Anda punya **akun Zapier berbayar** dan koneksi
Zapier↔Acuity Scheduling sudah ada di akun Zapier Anda.

Anda perlu membangun satu **Zap 5 langkah** di [zapier.com](https://zapier.com) (lewat browser, tidak bisa dibuat otomatis dari bot). Ini sudah teruji berhasil end-to-end.

**Langkah 1 — Trigger: "Webhooks by Zapier" → "Catch Hook"**
- Buat Zap baru, pilih app **Webhooks by Zapier**, event **Catch Hook**.
- Kolom "Pick off a Child Key" biarkan kosong.
- Zapier akan memberi Anda sebuah **URL webhook** unik — salin URL ini,
  nanti dipakai untuk `ACUITY_ZAPIER_WEBHOOK_URL` di `.env`.
- Bot akan mengirim data ke URL ini berupa JSON:
  `{ "calendarId": ..., "appointmentTypeId": ..., "month": "YYYY-MM", "timezone": "Australia/Perth", "storageKey": "..." }`
- Untuk mengisi data contoh supaya Zapier bisa mendeteksi field-nya, kirim
  satu request percobaan lewat PowerShell (ganti URL sesuai punya Anda):
  ```powershell
  $body = @{ calendarId = 9186224; appointmentTypeId = "60157489"; month = "2026-09"; timezone = "Australia/Perth" } | ConvertTo-Json
  Invoke-RestMethod -Uri "<URL_WEBHOOK_ANDA>" -Method Post -Body $body -ContentType "application/json"
  ```
  Lalu di Zapier klik **"Find new records"** → pilih record yang masuk → **Continue with selected record**.

**Langkah 2 — Action: "Acuity Scheduling" → "API Request (Beta)" (ambil tanggal kosong)**
- Pilih app **Acuity Scheduling**, gunakan koneksi yang sudah ada, action **"API Request (Beta)"**.
- Method: `GET`
- URL (isi base-nya saja, TANPA parameter):
  ```
  https://acuityscheduling.com/api/v1/availability/dates
  ```
- Biarkan **Headers** kosong.
- Isi **"Query string parameters"** (bagian terpisah di bawah URL) dengan 4 baris:
  | Key | Value |
  |---|---|
  | `month` | chip **1. Month** |
  | `appointmentTypeID` | chip **1. Appointment Type Id** |
  | `calendarID` | chip **1. Calendar Id** |
  | `timezone` | ketik manual `Australia/Perth` |

  > ⚠️ Penting: isi parameter di "Query string parameters", **JANGAN** ditulis manual jadi bagian dari string URL — kombinasi keduanya bisa memicu error Zapier `"argument of type 'NoneType' is not iterable"`.

**Langkah 3 — Action: "Code by Zapier" → "Run Javascript" (pilih tanggal terdekat)**
- Input Data, satu field: `datesJson` = chip **Response Body** dari Langkah 2.
- Kode:
  ```javascript
  const today = new Date().toISOString().slice(0, 10);
  let list = [];
  try { list = JSON.parse(inputData.datesJson || "[]"); } catch (e) { list = []; }
  const valid = list.map(d => d.date).filter(d => d >= today).sort();
  output = [{ nextDate: valid[0] || "" }];
  ```

**Langkah 4 — Action: "Acuity Scheduling" → "API Request (Beta)" (ambil jam kosong di tanggal itu)**
- Sama seperti Langkah 2, tapi:
- URL: `https://acuityscheduling.com/api/v1/availability/times`
- "Query string parameters":
  | Key | Value |
  |---|---|
  | `date` | chip **Next Date** dari **Langkah 3** |
  | `appointmentTypeID` | chip **1. Appointment Type Id** |
  | `calendarID` | chip **1. Calendar Id** |
  | `timezone` | ketik manual `Australia/Perth` |

**Langkah 5 — Action: "Storage by Zapier" → "Set Value"**
> Catatan: action **"Respond to Webhook"** tidak tersedia di semua akun
> Zapier (kami cek dan memang tidak muncul di daftar pilihan pada
> beberapa akun). Sebagai gantinya, Zap ini **menulis hasilnya ke Storage
> by Zapier** (kotak penyimpanan key-value bawaan Zapier, gratis dipakai),
> dan bot akan memanggil webhook untuk memicu Zap lalu **mengecek**
> ("polling") Storage ini sampai hasilnya muncul (maksimal ~15 detik).
- Pilih app **Storage by Zapier**, action **"Set Value"**.
- **Key**: isi dengan **satu chip saja** — chip **1. Storage Key** dari Langkah 1 (Catch Hook).
  > ⚠️ **PENTING, sering salah**: JANGAN diketik manual sebagai
  > `{{1. Calendar Id}}_{{1. Appointment Type Id}}_{{1. Month}}` — itu key
  > yang HANYA benar untuk pencarian "tanggal terdekat". Bot sebenarnya
  > SUDAH menghitung key yang benar (beda untuk "tanggal terdekat" vs
  > "tanggal spesifik") dan mengirimkannya lewat field `storageKey` di
  > payload webhook — jadi field Key di sini **cukup pakai chip
  > "1. Storage Key" saja**, tidak perlu disusun manual. Kalau Key di sini
  > dibangun manual dari Calendar Id/Appointment Type Id/Month, permintaan
  > TANGGAL SPESIFIK (README 5c) tidak akan pernah cocok dan akan selalu
  > timeout, walau Zap-nya sendiri berjalan sukses.
- **Value**: isi dengan kombinasi teks + chip (ini akan jadi satu string JSON):
  ```
  {"date":"{{3. Next Date}}","timesJson":{{4. Response Body}}}
  ```
  (Ketik tanda kutip dan kurung kurawal-nya manual, sisipkan chip **Next Date** dari Langkah 3 dan chip **Response Body** dari Langkah 4 di posisi yang ditunjukkan.)
- Kalau ini pertama kali Anda pakai Storage by Zapier, setelah **Continue** Zapier akan menampilkan sebuah **"Secret"** (kode acak) — **salin kode ini**, nanti dipakai untuk `ACUITY_ZAPIER_STORAGE_SECRET` di `.env`.
- **Test step**.

Setelah semua langkah terisi & test berhasil, klik **Publish** di pojok kanan atas, lalu:

1. Isi `.env`:
   ```
   ACUITY_ZAPIER_WEBHOOK_URL=<URL dari Langkah 1>
   ACUITY_ZAPIER_STORAGE_SECRET=<Secret dari Langkah 5>
   ```
   **Kosongkan** `ACUITY_USER_ID` dan `ACUITY_API_KEY` (tidak dipakai di jalur ini).
2. Setiap RMA di `data/rma-directory.json` sudah diisi `appointmentTypeId`
   masing-masing (lihat bagian 5 poin 5 — appointment type terikat ke
   calendar tertentu, tidak ada satu ID untuk semua RMA). Bot otomatis
   mengirim `appointmentTypeId` milik RMA yang bersangkutan ke Zap ini lewat
   payload webhook, jadi tidak perlu diisi manual di `.env`.
3. Kalau ke depannya perlu cek/ganti daftar appointment type (misal ada RMA
   baru), Anda bisa memanfaatkan Zap ini sendiri: sementara ganti URL di
   Langkah 2/4 jadi `https://acuityscheduling.com/api/v1/appointment-types`
   (tanpa parameter, kosongkan "Query string parameters"), lalu **Retest
   step** — hasilnya akan menampilkan seluruh appointment type beserta ID,
   `calendarIDs`, dan harganya di panel "Data out". Setelah selesai lihat,
   kembalikan URL & parameternya seperti semula.
4. Restart bot (`npm start` lagi). Tidak perlu scan ulang QR.

> Setiap kali bot mengecek jadwal (dibatasi cache 10 menit per proses), Zap
> ini akan berjalan maksimal 2 kali per RMA (bulan ini + bulan depan kalau
> perlu) — jadi konsumsi "task" Zapier Anda tetap kecil dan wajar.

## 5c. Tambahan: mendukung permintaan TANGGAL SPESIFIK ("ada slot tanggal 20 September?")

Secara default, Zap di atas (5b) hanya mencari **tanggal terdekat** yang
kosong — kalau pelanggan minta tanggal tertentu (mis. "ada jadwal kosong
tanggal 20 September?"), bot sudah bisa **mengenali tanggal itu dari
pesannya**, tapi supaya benar-benar mendapat jawaban untuk tanggal itu
(bukan cuma tanggal terdekat), **Langkah 3** (Code by Zapier) di Zap Anda
perlu sedikit disesuaikan:

1. Buka Zap Anda di Zapier, klik **Langkah 3 (Code by Zapier)** untuk edit.
2. Di bagian **Input Data**, tambah satu field baru:
   | Key | Value |
   |---|---|
   | `requestedDate` | chip **1. Requested Date** (dari Langkah 1 / Catch Hook) |

   (Field `requestedDate` ini otomatis dikirim bot lewat webhook setiap
   kali pelanggan menyebut tanggal spesifik — kalau field ini belum
   muncul sebagai pilihan chip, kirim dulu satu pesan test ke bot yang
   menyebut tanggal, mis. "ada slot tanggal 20 September?", supaya
   Zapier "melihat" field itu masuk, baru field-nya akan muncul di daftar chip.)
3. Ganti isi kode di Langkah 3 menjadi:
   ```javascript
   const requestedDate = (inputData.requestedDate || "").trim();
   if (requestedDate) {
     // Pelanggan minta tanggal spesifik — langsung pakai tanggal itu,
     // tidak perlu cari tanggal terdekat lagi. Langkah 4 akan mengecek
     // jam kosong di tanggal ini (kalau memang tidak ada slot, Langkah 4
     // akan balik array kosong — itu jawaban yang valid, bukan error).
     output = [{ nextDate: requestedDate }];
   } else {
     const today = new Date().toISOString().slice(0, 10);
     let list = [];
     try { list = JSON.parse(inputData.datesJson || "[]"); } catch (e) { list = []; }
     const valid = list.map(d => d.date).filter(d => d >= today).sort();
     output = [{ nextDate: valid[0] || "" }];
   }
   ```
4. **Retest step** Langkah 3.
5. Buka **Langkah 5** (Storage by Zapier → Set Value) dan pastikan field
   **Key**-nya memakai chip **1. Storage Key** saja (BUKAN disusun manual
   dari Calendar Id/Appointment Type Id/Month) — lihat catatan ⚠️ di
   bagian 5b Langkah 5 di atas. Ini WAJIB untuk fitur tanggal spesifik:
   kalau Key masih disusun manual, permintaan tanggal spesifik akan selalu
   tersimpan di key yang salah dan tidak akan pernah ditemukan bot (selalu
   timeout walau Zap-nya sendiri sukses).
6. **Publish** ulang Zap-nya (tombol Publish di pojok kanan atas —
   perubahan tidak otomatis aktif tanpa ini).

Setelah ini aktif, bot akan menyimpan hasil pencarian tanggal spesifik ke
key Storage yang berbeda dari pencarian "tanggal terdekat" biasa (supaya
tidak saling menimpa), dan akan memberi tahu Claude secara jujur kalau
suatu RMA ternyata kosong di tanggal yang diminta (bukan berpura-pura ada).

> Kalau langkah ini **belum** dilakukan, permintaan tanggal spesifik tetap
> aman (tidak akan salah menjawab) — bot cuma akan menunggu ~20 detik lalu
> mengarahkan ke link booking umum (`CONSULTATION_FALLBACK_URL`), karena
> Zap belum tahu cara memakai `requestedDate`.

## 5d. Rekomendasi jenis konsultasi + harga sesuai situasi pelanggan

Selain jadwal, bot juga bisa merekomendasikan **jenis konsultasi yang sesuai**
dengan situasi visa pelanggan (mis. pernah **ditolak/refused**, **overstay**,
**dibatalkan/cancelled**, perlu **Administrative Review Tribunal**, atau
**Ministerial Intervention**) beserta **harga resminya per RMA** — bukan
cuma menyarankan "General Visa Consultation" untuk semua orang.

Cara kerja:
- Kalau pesan pelanggan mengandung kata kunci yang cocok dengan salah satu
  situasi (mis. "visa saya ditolak", "kena overstay", "visa dibatalkan"),
  bot otomatis mendeteksinya (`detectVisaSituation` di `src/answer.js`) dan
  memberi tahu Claude jenis konsultasi + harga yang sesuai, supaya
  direkomendasikan secara natural (dengan dikonfirmasi dulu ke pelanggan,
  bukan didiagnosis sepihak).
- Kalau tidak ada situasi spesifik yang terdeteksi tapi pelanggan tetap
  menyinggung soal konsultasi/booking, bot memberi referensi harga
  **General Visa Consultation** saja.
- Sumber data harga: `data/consultation-fees.json` — daftar harga per RMA
  per jenis konsultasi (dalam AUD), diberikan langsung oleh pemilik bisnis.
  Untuk mengubah harga di kemudian hari, edit file ini langsung (tidak perlu
  ubah kode) lalu restart bot.
- **Jadwal kosong real-time berlaku untuk SEMUA jenis konsultasi.** Bot
  hanya punya satu `appointmentTypeId` Acuity per RMA di
  `data/rma-directory.json` (dipakai untuk cek jadwal kosong lewat
  Acuity/Zapier, bagian 5/5b), tapi jadwal kosong itu pada dasarnya adalah
  jadwal kosong RMA-nya sendiri (kapan dia available), bukan jadwal yang
  beda-beda per jenis konsultasi — jadi jam kosong yang sama berlaku baik
  untuk General Visa Consultation maupun Refusal/Cancellation/Overstay/
  ART/Ministerial Intervention. Bot diinstruksikan untuk langsung
  menyarankan jam-jam kosong itu berapa pun jenis konsultasi yang cocok
  dengan situasi pelanggan.

## 5e. Link booking per RMA & per jenis konsultasi

Selain harga (5d), bot juga sekarang tahu **link booking Acuity yang PAS**
untuk tiap kombinasi RMA + jenis konsultasi (bukan cuma satu link generik
untuk semua orang):

- Kalau pelanggan sudah menyebutkan **RMA spesifik** di pesannya (mis. "mau
  konsul sama Abrar" atau "booking ke bu Indah"), bot memberikan link
  booking khusus RMA itu, untuk jenis konsultasi yang sedang dibahas
  (`detectMentionedRma()` di `src/answer.js`).
- Kalau pelanggan **belum menyebutkan RMA spesifik**, bot memberikan link
  booking umum ("Our Migration Agent" — tidak terkunci ke satu RMA
  tertentu), untuk jenis konsultasi yang sesuai.
- Sumber data: `data/consultation-links.json`, diambil dari dokumen "Link
  Konsultasi.docx" yang diberikan pemilik bisnis. Untuk mengubah/menambah
  link di kemudian hari, edit file ini langsung lalu restart bot.
- **RMA Nicholas Kish memang HANYA melayani 2 jenis konsultasi**: General
  Visa Consultation dan Australia Visa Refusal (dikonfirmasi pemilik
  bisnis — bukan data yang belum lengkap). Kalau pelanggan minta booking
  Nicholas Kish untuk salah satu dari 4 jenis lainnya (Cancellation,
  Overstay, ART, Ministerial Intervention), bot akan **jujur bilang
  Nicholas tidak menangani jenis itu** dan menyarankan RMA lain yang
  menangani, sambil memberi link booking umum supaya pelanggan bisa pilih
  RMA yang tersedia — bukan diam-diam mengarahkan seolah tetap booking
  dengan Nicholas. Data harga (`data/consultation-fees.json`) dan link
  (`data/consultation-links.json`) untuk Nicholas Kish sengaja hanya
  berisi 2 jenis ini.
- Link ini (dari `consultation-links.json`) dipakai untuk SEMUA balasan
  soal konsultasi — termasuk saat bot juga menampilkan jadwal kosong
  real-time dari Acuity (bagian 5/5b): jam kosongnya tetap dari data
  Acuity, tapi link yang disebutkan ke pelanggan memakai link kategori
  yang tepat dari sini, bukan link mentah hasil Acuity.

## 5f. Sumber knowledge base tambahan: halaman resmi Home Affairs

Selain website ONEderland sendiri, bot bisa "membaca" halaman **resmi**
Department of Home Affairs Australia (`immi.homeaffairs.gov.au`) sebagai
sumber tambahan — supaya jawaban soal aturan/syarat visa mengikuti sumber
pemerintah yang paling otoritatif, bukan cuma dari website perusahaan.
Crawler sekarang mendukung **beberapa sumber sekaligus** yang digabung ke
satu knowledge base, masing-masing ditandai jelas (label sumbernya ikut
disebutkan ke Claude, supaya ia tahu mana "fakta perusahaan" vs mana
"aturan resmi pemerintah").

Contoh menambahkan sumber Home Affairs (jalankan setelah crawl website
perusahaan seperti biasa di bagian 2):
```bash
node src/crawler.js https://immi.homeaffairs.gov.au/visas/getting-a-visa/visa-listing/partner-onshore \
  --source-key=homeaffairs --source-label="Home Affairs (resmi pemerintah)" \
  --path-prefix=/visas/getting-a-visa/visa-listing --depth=1 --max=60 \
  --user-agent=browser
```
- `--source-key` dan `--source-label` menandai ini sumber terpisah (tidak
  menimpa hasil crawl website perusahaan).
- `--path-prefix` **penting** untuk situs sebesar Home Affairs — membatasi
  crawler supaya hanya mengikuti link yang path-nya diawali prefix itu
  (di atas: hanya halaman visa listing), bukan mencoba meng-crawl seluruh
  situs pemerintah.
- `--user-agent=browser` **penting untuk Home Affairs** — situs pemerintah
  ini menolak (HTTP 403) request yang User-Agent-nya terang-terangan
  mengaku sebagai bot (bawaan crawler ini, dipakai untuk website
  perusahaan sendiri yang tidak keberatan). Flag ini membuat crawler
  mengaku sebagai browser biasa (Chrome), bukan bot — situs pemerintah
  biasanya baru mengizinkan setelah ini. Kalau masih tetap 403 walau
  sudah pakai flag ini, kemungkinan situsnya punya proteksi tambahan
  (mis. cek JavaScript/captcha) yang tidak bisa diakali crawler sederhana
  ini — dalam kasus itu, lewati saja sumber Home Affairs (tidak kritis,
  lihat peringatan di bawah) dan lanjut ke bagian selanjutnya.
- Jalankan ulang perintah yang sama kapan pun ingin memperbarui sumber ini
  — hasil lama untuk source key `homeaffairs` otomatis diganti, sumber
  lain (website perusahaan) tidak ikut terhapus.
- Halaman lain yang relevan bisa ditambahkan dengan cara sama, ganti URL
  awal & `--source-key` sesuai kebutuhan (mis. halaman subclass 482, ART,
  dsb).

> ⚠️ **Keterbatasan penting**: Home Affairs menampilkan **nominal biaya
> visa** (DHA fee/"visa application charge") lewat kalkulator interaktif
> ([Visa Pricing Estimator](https://immi.homeaffairs.gov.au/visas/visa-pricing-estimator)),
> BUKAN sebagai teks statis di halaman — jadi meng-crawl domain ini **tidak
> otomatis mengambil angka biaya pemerintah** (crawler cuma membaca HTML
> mentah, tidak menjalankan JavaScript kalkulatornya). Untuk nominal biaya
> pemerintah, lihat bagian 5g di bawah — itu diisi manual, bukan hasil
> crawl. Sumber ini tetap berguna untuk syarat eligibility, proses, dan
> deskripsi visa (bukan nominal biaya).

> ⚠️ **Update: halaman Home Affairs ternyata juga tidak bisa di-crawl sama
> sekali** (bukan cuma nominal biayanya). Setelah flag `--user-agent=browser`
> berhasil melewati blokir HTTP 403, ternyata halamannya tetap gagal diambil
> dengan pesan `[SKIP: konten kosong]` — halaman ini rupanya adalah *single-page
> application* yang kontennya dimuat lewat JavaScript setelah halaman terbuka,
> jadi crawler (yang cuma membaca HTML mentah, tidak menjalankan JavaScript)
> melihatnya kosong. Ini keterbatasan arsitektur yang sama seperti kalkulator
> biaya di atas, dan berlaku untuk semua halaman visa-listing Home Affairs yang
> dicoba. **Kesimpulan: sumber Home Affairs ini di-skip sepenuhnya** (tidak
> dipakai di knowledge base) — tidak kritis untuk bot karena data biaya sudah
> diselesaikan lewat 5g di bawah, dan info eligibility/syarat visa tetap bisa
> dijawab dari knowledge base website ONEderland sendiri yang sudah cukup
> lengkap. Kalau di masa depan ingin tetap memasukkan info dari Home Affairs,
> satu-satunya cara adalah lewat browser automation (mis. Playwright) yang bisa
> menjalankan JavaScript — di luar cakupan crawler sederhana ini.

> ⚠️ **Perhatian saat update ke versi baru (misal lewat zip)**: setiap paket
> update yang dikirim SELALU menyertakan `data/knowledge_base.json` versi
> "bawaan" (data seed contoh, bukan hasil crawl asli Anda) — supaya paket yang
> dikirim tidak membawa data testing yang tidak sengaja tersimpan. **Kalau Anda
> extract zip update ke folder kerja yang sudah ada, file ini akan MENIMPA
> hasil crawl asli Anda** (jumlah halaman bisa turun drastis, mis. dari 52
> halaman jadi cuma 3). **Solusinya: setelah extract zip update apa pun,
> SELALU jalankan ulang** `npm run crawl -- https://www.onederland.com.au`
> (dan sumber tambahan lain kalau ada) sebelum menjalankan bot, supaya
> knowledge base kembali berisi data asli Anda.

## 5g. Biaya jasa profesional & DHA fee per jenis visa — data manual terverifikasi

Selain biaya konsultasi awal (5d, `consultation-fees.json`), bot sekarang
juga tahu **dua jenis biaya lain per jenis visa**, disimpan di
`data/visa-fees.json`:

1. **Biaya jasa profesional** — biaya mengurus visa itu SECARA LENGKAP
   (jauh lebih besar dari biaya konsultasi awal, mis. A$5.500–A$7.500 untuk
   Skilled Independent 189), dibayar ke ONEderland.
2. **DHA fee / visa application charge** — biaya RESMI yang dibayar
   LANGSUNG ke pemerintah Australia (Department of Home Affairs), TIDAK
   ADA hubungannya dengan biaya ONEderland.

Ini fitur baru dari feedback tim: sebelumnya bot **sama sekali tidak
punya data soal biaya jasa profesional** — kemungkinan besar inilah
penyebab temuan "consultation fee salah" saat testing (bot mungkin
menjawab pakai angka konsultasi yang kecil padahal yang ditanyakan adalah
biaya urus visa lengkap yang jauh lebih besar, atau sebaliknya).

**Soal DHA fee — kenapa tidak dari immi.homeaffairs.gov.au langsung:**
sudah dicek (lihat 5f), situs itu menyajikan nominal biaya lewat kalkulator
JavaScript interaktif, bukan teks statis, jadi tidak bisa diambil otomatis
oleh crawler. Sumber data DHA fee & biaya profesional di
`data/visa-fees.json` adalah **halaman resmi ONEderland sendiri**:
https://onederland.com.au/id/tarif-agen-migrasi-resmi/ (per halaman itu,
tarif berlaku "per Juli 2026" dan SATU jadwal untuk seluruh agency, tidak
beda-beda per RMA). Data diambil lewat ekstraksi otomatis dari halaman
tersebut — **disarankan pemilik bisnis mengecek sekilas beberapa baris**
di `data/visa-fees.json` untuk memastikan tidak ada salah baca, karena ini
angka yang langsung memengaruhi keputusan finansial klien.

- Cara mengubah: edit `data/visa-fees.json` langsung (field
  `professionalFeeText`, `dhaFeeText`, `notes` per jenis visa, ditemukan
  lewat `keywords`), lalu update `verifiedAt` di bagian atas file dan
  restart bot.
- Bot otomatis menambahkan **peringatan "perlu diverifikasi ulang"** kalau
  `verifiedAt` sudah lebih dari 180 hari (DHA biasanya menaikkan fee tiap 1
  Juli, dan biaya profesional juga bisa berubah) — jadi disarankan cek
  ulang halaman sumber & update `verifiedAt` setiap tahun.
- Bot diinstruksikan untuk **tidak pernah mencampur 3 jenis biaya** (biaya
  konsultasi awal / biaya jasa profesional / DHA fee) — kalau pelanggan
  tanya "berapa biayanya" secara umum, bot akan tanya dulu maksudnya yang
  mana sebelum kasih angka.
- Kalau ada jenis visa yang ditanyakan pelanggan TAPI tidak ada entrinya di
  `data/visa-fees.json`, bot tidak akan mengarang angka — akan bilang jujur
  perlu dicek ke tim.

**Bug yang sudah diperbaiki (dilaporkan 2026-09-14): Partner Visa tidak
muncul datanya kalau ditanya secara umum.** Sebelumnya, entri
`"309-100"` (apply dari luar negeri) dan `"820-801"` (apply dari dalam
Australia) hanya cocok kalau pelanggan menyebut nomor subclass (309/100/
820/801) atau kata onshore/offshore. Pertanyaan natural seperti *"biaya
DHA Fee partner visa"* (tanpa nomor subclass, tanpa onshore/offshore)
tidak cocok dengan keyword manapun, sehingga bot tidak dapat instruksi
biaya sama sekali dan jatuh ke jawaban default "belum ada data, cek ke
kalkulator Home Affairs" — padahal datanya sebenarnya ADA di file ini.

Sudah diperbaiki di `src/answer.js` (`formatVisaFeeForPrompt`): kalau
pesan menyebut "partner visa"/"visa pasangan" secara umum TANPA nomor
subclass/onshore/offshore, bot sekarang langsung memakai data gabungan
dari kedua entri (kebetulan biaya profesional & DHA fee untuk kedua
jalur PERSIS SAMA, jadi aman digabung tanpa perlu tanya balik jalur mana
dulu). Kalau pelanggan sudah spesifik (mis. "820", "309", "onshore",
"luar negeri"), bot tetap pakai entri yang sesuai seperti biasa.

⚠️ **Kemungkinan ada pola serupa di jenis visa lain** yang keyword-nya
juga mengharuskan istilah spesifik (mis. Tourist Visa: `tourist-onshore`
dan `tourist-offshore` cuma cocok kalau ada kata "onshore"/"offshore" di
pesan, tidak ada keyword umum "tourist visa" polos). Ini belum
diperbaiki karena Tourist Visa DHA fee-nya BEDA antara onshore
(A$630) dan offshore (A$250) — tidak seaman Partner Visa untuk digabung
otomatis. Kalau ini juga jadi masalah di testing berikutnya, beri tahu
saya supaya ditambahkan logika serupa (mis. tanya balik jalur mana dulu,
atau sebutkan dua-duanya dengan jelas mana yang mana).

**Fitur baru (2026-09-14): bot tanya klarifikasi kalau DHA fee ditanya
tanpa jenis visa yang jelas.** Kalau pelanggan menyebut DHA fee/biaya
resmi pemerintah (mis. "berapa DHA fee-nya?", "DHA fee visa saya
berapa?") TAPI dari pesan itu belum jelas visa jenis apa yang dimaksud
(tidak cocok ke entri manapun di `visa-fees.json`, dan bukan kasus
Partner Visa generik di atas yang datanya sudah pasti sama), bot
SEKARANG akan **tanya balik secara singkat dulu jenis visanya** —
bukan langsung bilang "tidak ada data" atau mengarahkan ke kalkulator
Home Affairs seperti sebelumnya. Begitu pelanggan menjawab jenis
visanya di pesan berikutnya, bot baru memberi angka yang sesuai.
Kata kunci yang memicu ini: "dha fee", "dha", "visa application
charge", "biaya dha", "biaya pemerintah", "biaya resmi pemerintah",
"biaya resmi imigrasi", "government fee", "biaya negara". Logikanya di
`formatVisaFeeForPrompt()` (`src/answer.js`) — pengecekan ini jalan
PALING TERAKHIR (setelah dicoba cocokkan ke entri spesifik & kasus
Partner Visa generik), jadi tidak mengganggu pertanyaan yang memang
sudah jelas jenis visanya.

## 5h. Initial assessment per jenis visa sebelum menawarkan konsultasi (Priority 2 — feedback internal)

**Sumbernya**: poin A ("Initial Assessment & Conversation Flow") di dokumen
feedback internal tim, prioritas ke-2 setelah accuracy/knowledge base.
Instruksi aslinya: *"Jangan terlalu cepat menghentikan assessment atau
langsung menawarkan consultation. Untuk setiap jenis visa, chatbot perlu
mengikuti checklist initial assessment yang relevan dan menggali informasi
dasar secara bertahap sebelum menyimpulkan eligibility atau merekomendasikan
consultation."* Dokumen feedback TIDAK merinci isi checklist per jenis visa
— jadi checklist di bawah disusun berdasarkan pengetahuan umum migrasi
Australia, dikonfirmasi pendekatannya dengan pemilik bisnis (2026-09-14).

**Cara kerja**: `data/assessment-checklists.json` berisi **10 kategori visa
luas** (Skilled Migration, Employer Sponsored, Partner & Family, Student,
Visitor/Tourist, Working Holiday, Citizenship, Refusal/Cancellation/Overstay,
Business & Talent, Tribunal & Ministerial Intervention), masing-masing
dengan `keywords` (untuk deteksi) dan `checklist` (4-6 poin info yang perlu
digali). Begitu pesan pelanggan menyebut jenis visa yang cocok dengan salah
satu kategori, `formatAssessmentChecklistForPrompt()` (`src/answer.js`)
menyisipkan instruksi ke Claude untuk:
- Menggali poin-poin checklist itu **secara bertahap** (maksimal 1-2 poin
  per balasan, bukan sekaligus seperti formulir).
- **Cek dulu riwayat chat** — kalau suatu poin sudah pernah dibahas, tidak
  ditanya ulang.
- **Tidak menyimpulkan eligibility** ("pasti bisa"/"pasti tidak bisa") —
  itu keputusan RMA lewat konsultasi penuh.
- Baru menawarkan konsultasi secara natural setelah sebagian besar
  checklist terjawab, bukan di pesan pertama begitu jenis visa disebut.

**⚠️ Perubahan perilaku penting**: sebelumnya, SEKADAR MENYEBUT jenis visa
(mis. "partner visa") langsung memicu bot menawarkan jadwal RMA + link
booking (lewat `VISA_TYPE_KEYWORDS` yang ikut dihitung sebagai "intent
konsultasi"). Ini bertentangan dengan feedback tim (poin A di atas, dan
poin C soal hindari hard-selling yang menyusul di Priority 4) — jadi
sekarang **deteksi jenis visa dipisah total dari intent konsultasi**:
- Kalau pelanggan CUMA menyebut jenis visa (belum eksplisit minta
  booking/konsultasi, dan bukan situasi refusal/cancellation/overstay/dst
  yang sudah punya jalur sendiri): bot TIDAK proaktif menawarkan link
  booking, fokus dulu ke assessment.
- Kalau pelanggan SUDAH eksplisit minta konsultasi/booking (kata kunci
  "konsultasi", "booking", "jadwal", dst) ATAU situasinya cocok
  `situationKey` (refusal/cancellation/overstay/ART/ministerial — mekanisme
  lama, TIDAK diubah): bot tetap kasih jadwal RMA & link booking seperti
  biasa, TAPI diinstruksikan untuk tetap menggali poin assessment yang
  belum terjawab secara natural, bukan mengabaikannya.

**Cara mengubah checklist**: edit `data/assessment-checklists.json`
langsung — tambah/kurangi kategori, ubah `keywords` (untuk deteksi) atau
`checklist` (poin yang digali), lalu restart bot. Checklist ini TIDAK
pernah ditampilkan mentah ke pelanggan — hanya panduan internal untuk
Claude.

**Belum tercakup di update ini** (menyusul di prioritas berikutnya sesuai
priority order dokumen feedback):
- **Urgent case detection** (poin B, Priority 3) — bot belum secara
  eksplisit mengkategorikan kasus sebagai "urgent" (visa akan/sudah
  expired, deadline banding dekat, dst) untuk mempercepat rekomendasi
  konsultasi. Beberapa kategori checklist (`refusal-cancellation-overstay`,
  `tribunal-ministerial`) sudah dikasih catatan soal potensi urgency, tapi
  logika deteksi & jalur "urgent consultation" belum dibangun.
  Instruksi umum sudah ada ("tetap gali assessment secukupnya dulu
  walau urgent, jangan skip sama sekali"), tapi belum ada penanganan
  khusus/dipercepat.
- **Hard-selling reduction lebih lanjut** (poin C, Priority 4) — perubahan
  di atas sudah mengurangi hard-selling untuk kasus jenis-visa-disebut-saja,
  tapi belum ada audit menyeluruh ke bagian lain dari persona (mis. gaya
  bahasa "arahkan secara halus ke konsultasi" di system prompt).
- **Lead capture nama+email sebelum booking** (poin K, Priority 9) — belum
  dikerjakan.

## 5i. Gabungkan bubble chat berurutan sebelum dibalas (debounce)

**Masalahnya**: pelanggan sering mengetik beberapa bubble WhatsApp terpisah
untuk satu maksud (mis. "halo", lalu "saya mau tanya soal partner visa",
lalu "istri saya WN Australia") — kalau bot langsung membalas begitu
bubble PERTAMA masuk, balasannya jadi tidak nyambung dengan bubble
berikutnya yang menyusul beberapa detik kemudian, dan tiap bubble
memicu panggilan API terpisah (boros).

**Cara kerja sekarang**: pesan-pesan yang masuk berurutan dari kontak yang
sama DIKUMPULKAN dulu (bot TIDAK langsung membalas), lalu digabung jadi
SATU pesan gabungan dan baru dijawab sekaligus, ketika salah satu dari
dua kondisi ini terpenuhi:
1. **Jeda hening** — tidak ada bubble baru selama `MESSAGE_DEBOUNCE_MS`
   (default 10 detik) sejak bubble terakhir → dianggap pelanggan sudah
   selesai mengetik.
2. **Batas tunggu maksimum** — sudah `MESSAGE_MAX_WAIT_MS` (default 2
   menit) sejak bubble PERTAMA di batch itu, walau pelanggan masih terus
   mengetik → bot tetap membalas dengan apa yang sudah terkumpul sejauh
   itu, supaya pelanggan tidak menunggu tanpa batas. Bubble yang datang
   SETELAH batas ini terlewati otomatis masuk ke batch BARU (akan dibalas
   terpisah, bukan hilang).

**⚠️ Catatan teknis penting**: WhatsApp/Baileys **tidak** memberi cara
yang andal untuk mengetahui persis kapan lawan bicara "selesai mengetik"
secara literal (indikator sedang-mengetik pihak lain bergantung
pengaturan privasi mereka dan tidak selalu dikirim ke bot). Jadi
"MESSAGE_DEBOUNCE_MS" di atas adalah pendekatan **jeda hening** (standar
untuk bot chat), bukan mendeteksi status "typing..." WhatsApp yang
sesungguhnya — dalam praktiknya hasilnya setara: kalau tidak ada bubble
baru dalam waktu itu, pelanggan dianggap sudah selesai.

**Cara mengubah durasinya**: ubah `MESSAGE_DEBOUNCE_MS` /
`MESSAGE_MAX_WAIT_MS` di `.env` (nilainya dalam milidetik, mis.
`MESSAGE_DEBOUNCE_MS=15000` untuk jeda 15 detik), lalu restart bot.
Debounce yang terlalu pendek bisa membuat bot membalas sebelum pelanggan
selesai cerita; terlalu panjang membuat balasan terasa lambat — 10 detik
adalah titik awal yang wajar, sesuaikan setelah dites langsung.

**Implementasi**: `src/bot.js` — pesan masuk disimpan ke buffer per
kontak (`pendingBuffers`), dengan dua timer (`scheduleFlush()`): timer
debounce yang di-reset tiap ada bubble baru, dan pengecekan batas waktu
maksimum sejak bubble pertama. Batch yang sudah waktunya dibalas digabung
jadi satu teks (`texts.join("\n")`) lalu diproses seperti pesan biasa
lewat `generateAnswer()`. Batch per kontak diproses BERURUTAN lewat
`processingChains` (bukan paralel) supaya riwayat chat & urutan balasan
tetap konsisten walau ada batch baru menumpuk selagi batch sebelumnya
masih diproses Claude.

**⚠️ Keterbatasan**: buffer pesan ini disimpan di memori (bukan file) —
kalau bot di-restart TEPAT saat ada bubble yang sedang menunggu di buffer
(belum sempat dibalas), bubble itu akan hilang (pelanggan perlu mengirim
ulang). Ini kasus yang sangat jarang terjadi (restart biasanya hanya
terjadi karena koneksi WhatsApp putus, ditangani otomatis oleh pm2/logika
reconnect — bukan berarti proses Node-nya mati), tapi tetap perlu
diketahui.

## 5j. Upload & screening CV otomatis (visa kerja / skilled migration)

**Fitur ini di luar dokumen feedback internal** — permintaan tersendiri dari
pemilik bisnis (2026-09-16), untuk kategori visa kerja (Skilled Migration &
Employer Sponsored) yang butuh CV klien untuk assessment awal.

**Cara kerja:** kalau pelanggan mengirim file (PDF atau Word `.docx`) lewat
WhatsApp, bot otomatis:
1. Mengunggah file itu ke **Google Drive**, ke sebuah folder yang dibuat
   otomatis per kontak (nama folder = nomor WhatsApp + nama profil, mis.
   `62812xxxxxxx - Budi Santoso`), di dalam satu folder induk yang Anda
   tentukan.
2. Mengekstrak teks dari file itu (`src/cv-screening.js`).
3. Meminta Claude melakukan **saringan awal** (bukan keputusan final) —
   apakah profil CV ini secara umum terlihat menjanjikan untuk kategori
   Skilled Migration atau Employer Sponsored (kategori ditebak dari
   percakapan sebelumnya, default ke Skilled Migration kalau belum
   jelas), berdasarkan kriteria di `data/cv-screening-criteria.json`.
4. **Kalau hasilnya terlihat menjanjikan** → bot menyampaikan itu ke
   pelanggan secara hangat, lalu **menawarkan konsultasi** dengan RMA
   kami (pakai jalur booking yang sudah ada) — **KECUALI** alamat EMAIL
   pelanggan belum didapat (lihat "Syarat email + CV" di bawah).
5. **Kalau hasilnya belum jelas/kurang sesuai** → bot **TIDAK menolak
   secara langsung** dan **TIDAK menawarkan booking** di balasan itu —
   cukup bilang CV-nya sudah diterima dan **tim kami akan mengecek lebih
   lanjut** secara manual (keputusan eksplisit pemilik bisnis, supaya
   tidak ada calon klien yang merasa "ditolak bot" secara langsung).

Format selain PDF/Word (mis. foto/gambar) akan dibalas dengan permintaan
sopan untuk kirim ulang dalam format PDF/Word.

### Syarat email + CV sebelum konsultasi ditawarkan (keputusan eksplisit pemilik bisnis, 2026-09-16)

Khusus untuk kategori **Skilled Migration** dan **Employer Sponsored**
(BUKAN kategori visa lain — partner/student/tourist/dst tidak terpengaruh):
konsultasi/link booking **TIDAK AKAN ditawarkan/diberikan** sampai DUA hal
ini terpenuhi:
1. **Alamat EMAIL pelanggan** — bot akan memintanya secara natural di
   tengah percakapan assessment (BUKAN nomor WhatsApp, itu sudah otomatis
   diketahui dari kontak, tidak perlu ditanya).
2. **CV sudah diterima** (lihat alur upload di atas).

Ini berlaku **walau pelanggan sudah eksplisit minta booking** — untuk 2
kategori ini, bot akan tetap minta email/CV dulu sebelum kasih link,
bukan langsung menurutinya. Begitu email & CV sudah lengkap, konsultasi
ditawarkan seperti biasa (termasuk kalau hasil screening CV-nya
menjanjikan).

**Update 2026-09-16 — sekarang ditegakkan di level KODE, bukan cuma
prompt.** Awalnya syarat ini hanya berupa instruksi teks ke Claude
(seperti Priority 2), tapi ternyata tidak selalu ditaati konsisten (bot
kadang tetap menyarankan booking sebelum CV masuk). Sekarang statusnya
dihitung **deterministik oleh kode**, disimpan permanen per kontak di
`data/conversations/<kontak>.json` (field `cvReceivedAt` & `email`):
- `markCvReceived(jid)` (`src/memory.js`) dipanggil dari `src/bot.js`
  begitu file CV **berhasil diunduh** dari WhatsApp (tidak menunggu
  ekstraksi teks/screening berhasil — cukup filenya benar-benar sudah
  masuk).
- `setContactEmail(jid, email)` dipanggil begitu bot mendeteksi pola
  alamat email di pesan teks pelanggan (regex sederhana di `bot.js`).
- Di `generateAnswer()` (`src/answer.js`), kalau kategori visa butuh
  email+CV dan salah satunya belum tercatat, `bookingLinkText` (dan
  jadwal RMA dari Acuity) **tidak diisi sama sekali** sebelum dikirim ke
  Claude — jadi walau instruksi prompt-nya "dilanggar", Claude memang
  tidak diberi link/jadwal valid apapun untuk dibagikan. Instruksi teks
  di prompt (`formatAssessmentChecklistForPrompt()`) sekarang hanya
  mengatur *cara Claude merangkai kalimat* berdasarkan status yang sudah
  dihitung ini, bukan diminta menebak dari riwayat chat lagi.

**🐛→✅ Update 2026-09-17 — 2 bug lagi ditemukan & diperbaiki (gate masih
bisa "bocor" walau sudah ditegakkan di kode).** Setelah update di atas
dikirim, user tetap melaporkan bot menawarkan link booking sebelum
email+CV lengkap. Investigasi dari log nyata menemukan 2 penyebab:
1. **Deteksi kategori visa tidak "nempel" sepanjang percakapan.**
   `visaCategory` sebelumnya HANYA dihitung dari pesan pelanggan SAAT ITU
   SAJA (`detectVisaCategory(userMessage)`). Begitu pelanggan sudah
   menyebut "employer sponsored" di satu pesan lalu lanjut chat biasa
   ("perlu cv gak?", "kirim nanti ya", dst) TANPA menyebut ulang jenis
   visanya, deteksi kategori balik `null` untuk pesan-pesan itu — jadi
   gate email+CV (yang cuma aktif kalau kategori kebaca) ikut hilang,
   padahal percakapannya masih soal kategori yang sama. **Fix**:
   `detectVisaCategory()` sekarang punya fallback
   `detectVisaCategoryFromHistory()` — kalau pesan saat ini tidak
   menyebut kategori apapun, dicoba baca dari beberapa pesan TERAKHIR di
   riwayat chat, supaya gate tetap aktif selama masih dalam topik yang
   sama.
2. **Bahkan saat gate SUDAH aktif dan `bookingLinkText` SUDAH ditahan di
   kode, Claude tetap menyelipkan link booking di balasannya** (kemungkinan
   diambil dari isi KONTEKS/knowledge base, atau dari riwayat chat
   sebelumnya). **Fix — jaring pengaman terakhir**: sekarang ada
   pengecekan SETELAH Claude membalas — kalau gate sedang aktif TAPI
   balasan Claude entah bagaimana masih memuat link booking (dicek pola
   URL-nya, bukan cuma dipercaya dari instruksi), balasan itu **diganti
   total** dengan versi aman yang cuma minta bagian yang masih kurang
   (email/CV), tanpa link apapun — balasan asli yang ditolak dicatat ke
   log untuk investigasi kalau perlu. Ini memastikan syarat WAJIB dari
   pemilik bisnis benar-benar tidak bisa dilanggar oleh Claude, apapun
   sumber link-nya.

**⚠️ PENTING soal akurasi kriteria**: kriteria screening di
`data/cv-screening-criteria.json` **disusun sendiri** berdasarkan
pengetahuan umum syarat visa Australia — **BELUM dikalibrasi** dari contoh
CV asli yang tim ONEderland sudah pernah nilai "eligible" sebelumnya.
Sangat disarankan: kirim beberapa contoh (boleh disamarkan data pribadi
klien) supaya kriterianya diperbarui dan makin akurat sesuai standar tim
sendiri — cukup ringkasan pola generiknya (mis. "kandidat dengan 5+ tahun
pengalaman Software Engineer, S1 Ilmu Komputer, IELTS 7"), BUKAN CV mentah
klien (data pribadi).

### Setup Google Drive (Service Account)

Fitur upload ke Drive PAKAI Service Account (bukan akun Google pribadi Anda)
supaya bot bisa jalan otomatis 24 jam tanpa perlu login ulang/token expired
sewaktu-waktu. Langkah setup (sekali saja):

1. Buka [Google Cloud Console](https://console.cloud.google.com/), buat
   project baru (atau pakai yang sudah ada).
2. Aktifkan **Google Drive API** untuk project itu (menu "APIs & Services"
   → "Enable APIs and Services" → cari "Google Drive API" → Enable).
3. Buat **Service Account**: menu "IAM & Admin" → "Service Accounts" →
   "Create Service Account". Beri nama bebas (mis. "wa-chatbot-cv").
4. Setelah dibuat, buka service account itu → tab "Keys" → "Add Key" →
   "Create new key" → pilih **JSON** → file kunci akan otomatis terdownload.
   **Simpan file ini di komputer Anda** (mis. `C:\server\wa-chatbot\google-service-account.json`)
   — file ini rahasia, jangan dibagikan/di-commit ke mana pun.
5. Buka file JSON itu, salin nilai `client_email` (formatnya seperti
   `nama-service@nama-project.iam.gserviceaccount.com`).
6. Buat/tentukan folder Google Drive tujuan (folder induk tempat sub-folder
   per kontak akan dibuat otomatis) di akun Google Drive bisnis Anda. Klik
   kanan folder itu → **Share** → tempel email `client_email` dari langkah 5
   → beri akses **Editor** → Send/Share.
7. Ambil **ID folder** itu dari URL-nya di browser, contoh:
   `https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz` →
   ID-nya adalah `1AbCdEfGhIjKlMnOpQrStUvWxYz`.
8. Isi di `.env`:
   ```
   GOOGLE_SERVICE_ACCOUNT_KEY_PATH=C:\server\wa-chatbot\google-service-account.json
   GOOGLE_DRIVE_CV_PARENT_FOLDER_ID=1AbCdEfGhIjKlMnOpQrStUvWxYz
   ```
9. `npm install` (dependency baru: `googleapis`, `mammoth`, `pdfjs-dist`),
   lalu restart bot.

Kalau kedua nilai `.env` di atas dikosongkan, fitur upload ke Drive
otomatis nonaktif — bot TETAP men-screening CV dan membalas pelanggan
seperti biasa, cuma tidak menyimpan file-nya ke Drive (upload dianggap
"nice to have", bukan syarat mutlak).

### Detail teknis
- Ekstraksi teks PDF pakai `pdfjs-dist` (bukan paket populer `pdf-parse`,
  yang sempat dicoba tapi gagal total membaca PDF valid karena versi
  `pdf.js` bawaannya sangat lama/tidak terawat — `pdfjs-dist` adalah paket
  resmi Mozilla, jauh lebih tahan terhadap variasi PDF di dunia nyata).
- Ekstraksi teks DOCX pakai `mammoth`.
- **PDF hasil SCAN/FOTO (gambar, bukan teks asli) TIDAK BISA dibaca** — ini
  bukan OCR, cuma ekstraksi teks yang memang ada di file. Kalau ini
  terjadi, bot akan bilang ke pelanggan bahwa filenya belum bisa dibaca
  otomatis dan tim akan cek manual (bukan error/bot diam).
- Dokumen CV TIDAK ikut fitur gabungkan-bubble/debounce (bagian 5i) —
  diproses langsung begitu diterima, karena prosesnya (download + upload +
  screening) sudah makan waktu sendiri. Tapi tetap diproses BERURUTAN per
  kontak lewat mekanisme `processingChains` yang sama, supaya tidak
  tabrakan dengan batch pesan teks yang sedang diproses untuk kontak yang
  sama.
- **Fix 2026-09-16 — deteksi dokumen sekarang membongkar pembungkus pesan
  WhatsApp.** Sebelumnya, kalau CV dikirim dalam mode "pesan sementara"
  (disappearing messages) atau "lihat sekali" (view once), file-nya
  DIBUNGKUS di dalam field `ephemeralMessage`/`viewOnceMessage`/
  `viewOnceMessageV2`, dan bot GAGAL mendeteksinya sama sekali (dianggap
  bukan dokumen, bukan pesan teks — jadi diam total: tidak upload ke
  Drive, tidak screening, tanpa error apapun di log). Fungsi
  `getDocumentInfo()`/`unwrapMessage()` di `src/bot.js` sekarang membongkar
  pembungkus itu dulu sebelum mengecek `documentMessage`. **Kalau CV masih
  tidak muncul di Drive/tidak discreening setelah update ini, kemungkinan
  besar penyebabnya adalah komputer Anda belum menjalankan kode TERBARU
  (extract ulang zip ini dan restart bot) — ini penyebab paling sering
  terjadi selama pengembangan bot ini.**

## 6. Bot selalu online: auto-restart, log, dan notifikasi kalau offline

Bot ini berjalan di **komputer Anda sendiri** (bukan server cloud) — pilihan
ini sudah dikonfirmasi bersama pemilik bisnis. Konsekuensinya: **kalau
listrik atau internet di komputer itu benar-benar mati total, bot ikut mati
juga selama itu terjadi** — ini bukan sesuatu yang bisa diperbaiki lewat
software apapun selama bot tetap dijalankan secara lokal (satu-satunya cara
menghindarinya sepenuhnya adalah pindah ke server cloud yang menyala 24 jam
di tempat lain — bukan pilihan yang diambil untuk saat ini).

Yang **bisa** dan **sudah** dibangun untuk memperkuat ini di komputer lokal:
1. **Auto-restart** kalau bot crash (pakai pm2) — supaya error yang
   sebelumnya bikin bot berhenti total, sekarang otomatis pulih sendiri
   dalam hitungan detik tanpa perlu ada orang yang menyalakan ulang manual.
2. **Auto-start saat komputer dinyalakan ulang** (pm2 + startup service
   Windows) — supaya kalau komputer restart/listrik sempat mati lalu
   nyala lagi, bot ikut otomatis jalan lagi tanpa perlu dibuka manual.
3. **Log ke file** (`logs/bot-YYYY-MM-DD.log`) — supaya ada riwayat yang
   bisa dicek kapan saja: kapan bot terakhir online, pesan apa saja yang
   masuk/keluar, error apa yang pernah terjadi — termasuk saat bot berjalan
   di background lewat pm2 (yang terminalnya tidak selalu ada yang lihat
   langsung).
4. **Notifikasi otomatis lewat Zapier kalau bot berhenti melapor** ("dead
   man's switch") — karena kalau komputer itu benar-benar mati total
   (listrik/internet padam), **tidak ada proses apapun di komputer itu
   yang bisa mendeteksi atau melaporkan kejadian itu sendiri** — semuanya
   ikut mati, termasuk bot ini. Satu-satunya cara mendeteksi "bot ini sudah
   lama tidak memberi kabar" adalah dari **luar** komputer itu. Karena itu
   dipakai Zapier (jalan di server Zapier, bukan di komputer Anda): selama
   hidup, bot rutin "lapor sehat" (heartbeat) ke Zapier tiap beberapa
   menit; Zap terpisah yang jalan terus-menerus di cloud Zapier akan curiga
   dan mengirim notifikasi begitu laporan itu berhenti datang lebih dari
   beberapa menit — pemilik bisnis jadi tahu bot offline dalam hitungan
   menit, bukan baru sadar setelah ada pelanggan komplain berhari-hari
   kemudian.

### 6a. Auto-restart & auto-start pakai pm2

[pm2](https://pmnpm.io) adalah process manager Node.js yang menjaga bot
tetap jalan (restart otomatis kalau crash) dan bisa didaftarkan supaya ikut
menyala otomatis saat komputer dinyalakan.

> ⚠️ **Wajib dilakukan dulu sebelum pakai pm2**: jalankan bot dengan
> `npm start` biasa (bukan pm2) sampai **berhasil scan QR code dan
> terhubung ke WhatsApp** minimal sekali. Scan QR butuh terminal interaktif
> yang menampilkan QR code, dan pm2 menjalankan bot di background tanpa
> terminal interaktif — jadi kalau langsung pakai pm2 sebelum pernah login,
> Anda tidak akan bisa scan QR-nya. Sesi login tersimpan di
> `auth_session/`, jadi ini cukup dilakukan **sekali saja** (kecuali nanti
> logout / hapus folder itu).

1. Install pm2 secara global (sekali saja per komputer):
   ```bash
   npm install -g pm2 pm2-windows-startup
   ```
2. Daftarkan pm2 supaya ikut menyala otomatis saat Windows restart:
   ```bash
   pm2-startup install
   ```
3. Jalankan bot lewat pm2 (dari folder `wa-chatbot`):
   ```bash
   pm2 start ecosystem.config.cjs
   pm2 save
   ```
   `pm2 save` menyimpan daftar proses yang sedang jalan, supaya `pm2-startup`
   tahu apa yang harus dinyalakan ulang saat komputer restart.
4. Perintah pm2 yang sering dipakai:
   ```bash
   pm2 status              # lihat status bot (online/stopped, uptime, jumlah restart)
   pm2 logs wa-chatbot     # lihat log secara live (Ctrl+C untuk keluar, bot tetap jalan)
   pm2 restart wa-chatbot  # restart manual (mis. setelah ganti .env)
   pm2 stop wa-chatbot     # hentikan bot
   ```
   Konfigurasi auto-restart-nya (batas jumlah restart, jeda sebelum
   restart, dsb) ada di `ecosystem.config.cjs` — bisa disesuaikan kalau
   perlu, lalu `pm2 restart wa-chatbot` untuk memuat ulang.

> Kalau Anda ganti `.env` (mis. isi `HEARTBEAT_WEBHOOK_URL`), jalankan
> `pm2 restart wa-chatbot` supaya perubahan terbaca — pm2 tidak otomatis
> mendeteksi perubahan file `.env`.

### 6b. Log ke file

Setiap kali bot jalan (baik lewat `npm start` maupun pm2), semua log yang
biasanya tampil di terminal (pesan masuk/keluar, status koneksi, error)
sekarang **juga** disimpan ke file di folder `logs/`, satu file per hari:
`logs/bot-2026-09-09.log`, dst (format JSON per baris — mudah dibuka dengan
text editor biasa atau diproses lebih lanjut kalau perlu).

File log lebih tua dari `LOG_RETENTION_DAYS` hari (default 30) otomatis
dihapus setiap kali bot start, supaya folder ini tidak menumpuk tanpa batas
selama bertahun-tahun. Kalau ingin menyimpan lebih lama/lebih singkat, ubah
`LOG_RETENTION_DAYS` di `.env`.

Folder `logs/` berisi cuplikan pesan pelanggan (sama seperti
`data/conversations/`) — jangan dibagikan/di-commit ke repository publik.

**🐛→✅ Bug ditemukan & diperbaiki 2026-09-16 — file log bisa membengkak
sampai puluhan GB dalam 1 hari.** Root cause: kalau jendela/tab terminal
yang menjalankan bot ditutup (atau pipa output-nya terputus dengan cara
lain) SEMENTARA proses bot-nya sendiri tetap hidup di belakang, setiap
usaha bot mencetak sesuatu ke layar gagal dengan error `EPIPE: broken
pipe`. Sebelumnya, error itu ditangani dengan mencoba mencetak PESAN ERROR
itu ke layar juga — yang GAGAL LAGI dengan error yang sama — memicu
siklus tanpa henti, ribuan kali per detik, masing-masing sempat menulis
satu baris ke file log sebelum gagal lagi. Hasilnya: file log harian bisa
membengkak sampai 9,5 GB (dilaporkan user) dan berpotensi menghabiskan
seluruh disk komputer.

**Fix (sudah diterapkan, `src/logger.js` + `src/bot.js`):**
1. `process.stdout`/`process.stderr` sekarang punya handler `error` sendiri
   yang mengabaikan `EPIPE` di sumbernya — jadi tidak pernah sampai memicu
   siklus di atas sama sekali.
2. Semua pemanggilan `console.log`/`console.warn`/`console.error` di
   `logger.js` dibungkus supaya kalau GAGAL, kegagalan itu diabaikan diam-
   diam (tidak dicoba dicetak lagi) — mematikan akar penyebab loop-nya
   kalau ada penyebab lain di masa depan.
3. **Jaring pengaman baru**: kalau file log harian melebihi
   `LOG_MAX_FILE_BYTES` (default 200 MB, bisa diubah di `.env`), penulisan
   ke file log DIHENTIKAN OTOMATIS untuk hari itu (dengan satu baris
   peringatan) — supaya bug/loop APAPUN di masa depan tidak sampai
   menghabiskan seluruh disk lagi.

**Kalau Anda menemukan file `logs/bot-YYYY-MM-DD.log` yang sangat besar
(ratusan MB/GB)**: aman dihapus (isinya cuma log debug, BUKAN data
pelanggan asli — riwayat chat asli tersimpan terpisah di
`data/conversations/`). Disarankan juga menjalankan bot lewat **pm2**
(lihat 6a) alih-alih langsung di terminal biasa — pm2 menjalankan bot
sebagai proses background yang tidak tergantung jendela terminal tetap
terbuka, jadi kemungkinan pipa output terputus seperti ini jauh lebih
kecil.

### 6c. Notifikasi bot-offline lewat Zapier ("dead man's switch")

Fitur ini **opsional** — kalau `HEARTBEAT_WEBHOOK_URL` di `.env` dikosongkan,
fitur ini otomatis nonaktif dan bot tetap berjalan normal tanpa notifikasi
ini. Untuk mengaktifkan, buat **2 Zap** di [zapier.com](https://zapier.com)
(reuse akun Zapier & "Storage by Zapier" yang sama seperti bagian 5b, tidak
perlu akun baru).

**Zap A — "Terima Heartbeat Bot"** (menerima laporan "saya online" dari bot)

1. Trigger: app **Webhooks by Zapier**, event **Catch Hook**. Biarkan "Pick
   off a Child Key" kosong. Salin **URL webhook** yang diberikan — ini yang
   dipakai untuk `HEARTBEAT_WEBHOOK_URL` di `.env`.
2. Untuk mengisi data contoh, jalankan bot sekali (`npm start`, sampai
   terhubung ke WhatsApp) dengan `HEARTBEAT_WEBHOOK_URL` sudah diisi URL
   dari langkah 1 — bot otomatis mengirim satu heartbeat percobaan begitu
   terhubung. Di Zapier klik **"Find new records"** untuk menangkapnya.
3. Action: app **Storage by Zapier**, action **"Set Value"**.
   - **Key**: ketik manual `bot_heartbeat`
   - **Value**: chip **1. Timestamp** dari Langkah 1
   - Pakai **Secret** yang sama seperti `ACUITY_ZAPIER_STORAGE_SECRET` (kalau
     Zap 5b sudah pernah dibuat, pilih "Secret" yang sama di sini supaya
     satu kotak penyimpanan dipakai bersama).
4. Tambah satu action lagi (masih di Zap yang sama): **Storage by Zapier**
   → **"Set Value"** sekali lagi, untuk mereset flag notifikasi:
   - **Key**: ketik manual `bot_heartbeat_alerted`
   - **Value**: ketik manual `false`
   (Ini memastikan begitu bot online lagi setelah offline, flag "sudah
   dinotifikasi" ikut ter-reset, supaya notifikasi berikutnya bisa terkirim
   lagi kalau bot offline lagi di lain waktu.)
5. **Publish** Zap ini.

**Zap B — "Cek Bot Offline & Kirim Notifikasi"** (jalan terus di background, mengecek berkala)

1. Trigger: app **Schedule by Zapier**, event **Every Hour** atau **Every
   Day** — pilih **Every Hour** lalu di pengaturan trigger atur "Minutes"
   agar Zap ini jalan tiap 5-10 menit kalau paket Zapier Anda mendukung
   interval sesering itu (kalau tidak, "Every Hour" polos juga cukup,
   hanya saja notifikasi bisa telat sampai ~1 jam).
2. Action: **Storage by Zapier** → **"Get Value"**, Key: `bot_heartbeat`,
   Secret: sama seperti Zap A.
3. Action: **Code by Zapier** → **Run Javascript**. Input Data: field
   `lastHeartbeat` = chip **Value** dari Langkah 2. Kode:
   ```javascript
   const last = inputData.lastHeartbeat ? new Date(inputData.lastHeartbeat) : null;
   const minutesSince = last ? (Date.now() - last.getTime()) / 60000 : Infinity;
   // Anggap offline kalau tidak ada heartbeat sama sekali, atau sudah lebih
   // dari 10 menit sejak laporan terakhir (beri margin dari interval kirim
   // bot yang default 2 menit, supaya tidak salah alarm karena keterlambatan wajar).
   output = [{ isOffline: minutesSince > 10, minutesSince: Math.round(minutesSince) }];
   ```
4. Action: **Storage by Zapier** → **"Get Value"**, Key: `bot_heartbeat_alerted`, Secret sama.
5. Action: **Filter by Zapier** — lanjutkan hanya kalau:
   - **isOffline** dari Langkah 3 sama dengan `true`, DAN
   - **Value** dari Langkah 4 TIDAK sama dengan `true` (belum pernah
     dinotifikasi untuk keadaan offline yang sedang berlangsung ini)

   (Filter ini mencegah notifikasi terkirim berulang-ulang setiap kali Zap
   jalan selama bot masih offline — cukup sekali per kejadian offline.)
6. Action: **notifikasi pilihan Anda** — bisa Email by Zapier, Slack, SMS
   by Zapier, WhatsApp Business, dsb (tergantung app apa yang tersedia di
   akun Zapier Anda). Isi pesannya, contoh: "⚠️ Bot WhatsApp ONEderland
   sudah tidak melapor sejak {{3. Minutes Since}} menit lalu — kemungkinan
   offline (cek listrik/internet/komputer)."
7. Action: **Storage by Zapier** → **"Set Value"**, Key: `bot_heartbeat_alerted`, Value: `true`, Secret sama.
   (Ini yang membuat Langkah 5 memblokir notifikasi berikutnya sampai bot
   online lagi — begitu online, Zap A di atas otomatis mereset flag ini
   jadi `false` lagi.)
8. **Publish** Zap ini.

Setelah kedua Zap aktif dan `HEARTBEAT_WEBHOOK_URL` terisi di `.env`,
restart bot (`pm2 restart wa-chatbot` atau `npm start`). Anda bisa uji coba
alurnya dengan mematikan bot sengaja (`pm2 stop wa-chatbot`) dan menunggu
sampai notifikasi masuk, lalu `pm2 start wa-chatbot` lagi untuk
menghidupkannya kembali.

> Notifikasi ini memberi tahu pemilik bisnis **secepat mungkin** kalau bot
> berhenti bekerja — tapi tidak bisa menyalakan ulang listrik/internet dari
> jarak jauh. Kalau penyebabnya listrik/internet padam total, bot akan
> otomatis pulih sendiri (lewat pm2) begitu listrik/internet kembali normal
> tanpa perlu tindakan manual apapun; notifikasi ini hanya soal **tahu lebih
> cepat**, bukan mencegah downtime itu sendiri.

## 7. Catatan penting

- **Ini menggunakan koneksi WhatsApp tidak resmi** (Baileys, seperti WhatsApp
  Web/multi-device), bukan WhatsApp Business API resmi dari Meta. Cocok untuk
  penggunaan personal/UMKM. Gunakan secara wajar (jangan spam massal) untuk
  memperkecil risiko pembatasan oleh WhatsApp.
- Bot hanya menjawab dari apa yang benar-benar ada di knowledge base. Ini
  supaya tidak memberi informasi yang salah (misalnya harga atau janji yang
  tidak pernah disebutkan di website).
- Biaya yang perlu diperhatikan: pemakaian API Claude (per pesan, sangat
  murah dengan model default). Koneksi WhatsApp lewat Baileys sendiri gratis.
- Riwayat percakapan **disimpan permanen di disk** per kontak, di
  `data/conversations/<nomor>.json` (bukan cuma di memori proses), jadi bot
  tetap "ingat" walau di-restart. Nama pengirim diambil otomatis dari nama
  profil WhatsApp mereka (`pushName`) dan disimpan bersama riwayatnya. Folder
  ini berisi data pribadi pelanggan (isi chat) — jangan dibagikan/di-commit
  ke repository publik (sudah otomatis diabaikan lewat `.gitignore`), dan
  hapus isinya kapan saja kalau ingin bot "lupa" percakapan lama.

## Troubleshooting

**Error `model: <nama-model>` / 404 not_found saat memanggil Claude API** —
model itu sudah tidak tersedia lagi untuk akun Anda (Anthropic sesekali
memensiunkan model lama). Cek daftar model yang valid untuk API key Anda:
```bash
node -e "require('dotenv').config(); fetch('https://api.anthropic.com/v1/models', { headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' } }).then(r => r.json()).then(d => d.data.forEach(m => console.log(m.id)));"
```
Pilih salah satu yang mengandung kata "haiku" (paling murah/cepat), isi ke
`CLAUDE_MODEL` di `.env`, lalu restart bot.

**Error `"Your credit balance is too low"`** — saldo API Anthropic habis.
Isi saldo di [console.anthropic.com](https://console.anthropic.com) → Plans & Billing.
Ini terpisah dari langganan Claude.ai biasa (API dibayar per pemakaian).

**Error `"running scripts is disabled on this system"` saat `npm -v`** —
PowerShell Windows memblokir script. Jalankan sekali:
```powershell
Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned
```

**Bot tersambung ke WhatsApp tapi ada error `Bad MAC` / gagal dekripsi
pesan** — ini error dari dalam Baileys sendiri: kadang session enkripsi
(Signal protocol, bagian dari WhatsApp multi-device) sempat tidak sinkron
untuk satu pesan tertentu, cukup umum terjadi sesekali terutama setelah
koneksi sempat putus-nyambung. **Sudah diperbaiki (`src/bot.js` sekarang
memakai `msgRetryCounterCache`)** — dengan ini, kalau ada pesan yang gagal
didekripsi, Baileys otomatis meminta HP pengirim mengirim ulang pesannya,
jadi pesannya tidak hilang begitu saja (sebelumnya, pesan yang gagal
didekripsi cuma didiamkan/hilang, dan pelanggan merasa bot tidak
membalas). Perlu `npm install` ulang setelah update ini (ada dependency
baru, `node-cache`). Kalau errornya masih sering muncul juga setelah ini:
- Pastikan bot HANYA dijalankan di **satu tempat** dalam satu waktu (jangan
  `npm start` dobel, atau menjalankan bot ini bersamaan dengan bot/otomasi
  WhatsApp lain yang pakai akun yang sama) — dua koneksi aktif sekaligus
  dengan sesi yang sama adalah penyebab paling umum session jadi tidak
  sinkron terus-menerus.
- Kalau tetap sering, reset sesi sebagai langkah terakhir: hentikan bot,
  hapus folder `auth_session/`, `npm start` lagi, dan scan QR baru (riwayat
  chat di `data/conversations/` TIDAK ikut terhapus, cuma sesi login
  WhatsApp-nya).

**🐛→✅ Update 2026-09-17 — sekarang bot MENOLAK jalan kalau proses lain
sudah aktif (mencegah penyebab paling umum di atas).** Sebelumnya "jangan
jalankan dobel" hanya berupa imbauan di dokumentasi ini — user pernah
tanpa sengaja punya 3 proses `node.exe` aktif bersamaan (kemungkinan besar
karena jendela terminal ditutup tanpa mematikan proses dengan benar), yang
TERBUKTI merusak `auth_session` (menyebabkan badai error Bad MAC persis
seperti di atas) SEKALIGUS membuat file log membengkak tak terkendali
(lihat 6b). Sekarang `src/bot.js` membuat file kunci `.bot.lock` berisi
PID proses yang sedang aktif setiap kali start — kalau ada proses KEDUA
yang mencoba start sementara yang pertama masih hidup, proses kedua akan
langsung berhenti dengan pesan error yang jelas (bukan diam-diam jalan
berdampingan lagi seperti sebelumnya). File `.bot.lock` otomatis
dibersihkan saat bot berhenti dengan normal (`Ctrl+C`), dan otomatis
dianggap basi/aman ditimpa kalau PID di dalamnya ternyata sudah tidak
hidup (mis. komputer sempat mati mendadak).

**Bot tiba-tiba mati total dengan error `UnhandledPromiseRejection` /
`"the reason \"1006\""`, biasanya muncul tepat setelah log "Koneksi
terputus (kode ...). Mencoba menyambung ulang..."** — ini bug internal di
library Baileys sendiri: kadang koneksi WebSocket-nya putus mendadak (kode
1006 = abnormal closure) di tengah proses reconnect otomatis, dan promise
yang gagal itu tidak ditangkap oleh Baileys sendiri. Di Node.js versi baru
(termasuk Node 24), promise rejection yang tidak ditangani akan mematikan
seluruh proses secara default — jadi bot yang sebenarnya baik-baik saja
bisa tiba-tiba mati total. **Sudah diperbaiki** (`src/bot.js` menangkap
`unhandledRejection`/`uncaughtException` di level proses supaya cuma
dicatat ke log, bot tidak ikut mati) — update ke versi terbaru kalau masih
mengalami ini. Kalau update terbaru masih sesekali menampilkan log ini,
itu wajar (cuma dicatat), asal bot tetap jalan dan tetap membalas pesan.

**Balasan bot di WhatsApp menampilkan tanda bintang ganda `**` alih-alih
huruf tebal, atau ada tanda pisah "-"/"—" yang terasa aneh menyambung
kalimat** — WhatsApp memakai *satu* tanda bintang untuk huruf tebal
(`*tebal*`), bukan dua seperti Markdown biasa (`**tebal**`); kalau Claude
salah pakai format Markdown, tandanya akan tampil literal ke pelanggan.
Bot sekarang sudah diinstruksikan untuk selalu pakai format WhatsApp
(`src/answer.js`), plus ada jaring pengaman (`sanitizeForWhatsApp()`) yang
otomatis mengubah sisa `**kata**` jadi `*kata*` sebelum dikirim. Bot juga
sudah diinstruksikan untuk tidak lagi memakai tanda pisah di tengah
kalimat sebagai kata sambung.

## Struktur folder

```
wa-chatbot/
├── src/
│   ├── crawler.js               # ambil isi website → knowledge_base.json
│   ├── auto-crawl.js            # jadwalkan crawl ulang otomatis (opsional, lihat 2b)
│   ├── retrieval.js             # cari bagian knowledge base yang relevan
│   ├── acuity.js                # ambil jadwal kosong RMA dari Acuity Scheduling
│   ├── list-acuity-calendars.js # script bantu: lihat ID calendar & appointment type Acuity
│   ├── answer.js                 # panggil Claude untuk membuat jawaban (natural, pakai nama, riwayat & jadwal RMA)
│   ├── memory.js                 # simpan nama & riwayat chat per kontak secara permanen
│   ├── logger.js                 # log ke terminal + file harian di logs/ (lihat 6b)
│   ├── heartbeat.js              # lapor sehat berkala ke Zapier, dasar notifikasi bot-offline (lihat 6c)
│   ├── cv-screening.js           # ekstrak teks CV (PDF/DOCX) + screening otomatis pakai Claude (lihat 5j)
│   ├── drive.js                  # upload CV ke Google Drive (Service Account), folder per kontak (lihat 5j)
│   └── bot.js                    # koneksi WhatsApp & auto-reply
├── data/
│   ├── knowledge_base.json
│   ├── rma-directory.json       # daftar RMA + calendarId Acuity masing-masing
│   ├── consultation-fees.json   # harga konsultasi per RMA per jenis kasus (lihat 5d)
│   ├── consultation-links.json  # link booking per RMA per jenis kasus (lihat 5e)
│   ├── visa-fees.json            # biaya jasa profesional + DHA fee per jenis visa, data manual terverifikasi (lihat 5g)
│   ├── assessment-checklists.json # checklist initial assessment per 10 kategori visa luas (lihat 5h)
│   ├── cv-screening-criteria.json # kriteria screening CV per kategori visa kerja, disusun sendiri (lihat 5j)
│   └── conversations/           # riwayat chat per kontak (dibuat otomatis, jangan di-share)
├── logs/                        # log harian bot (dibuat otomatis, lihat 6b, jangan di-share)
├── ecosystem.config.cjs         # konfigurasi pm2 (auto-restart, lihat 6a)
├── .env.example
└── package.json
```

## Update 2026-11-24: SOP resmi tim GSM/Working Visa Team + bug upload CV ke Drive

### Bug: CV tidak pernah masuk ke Google Drive

**Penyebab**: `GOOGLE_DRIVE_CV_PARENT_FOLDER_ID` di `.env` ternyata berisi
`1HiL9FB7UAWA-JyfYr1TJRwkbJ02lw-Oi?usp` — ada sisa `?usp` di belakang ID
folder, kemungkinan besar ter-copy ikut dari URL share Google Drive lengkap
(`.../folders/<ID>?usp=sharing`) tanpa dipotong. Google Drive API menolak
ID folder yang seperti ini, jadi setiap upload CV selalu gagal diam-diam
(error-nya cuma masuk ke log, tidak menghentikan balasan ke pelanggan,
sesuai desain "upload Drive = nice to have").

**Fix**: nilainya diperbaiki jadi `1HiL9FB7UAWA-JyfYr1TJRwkbJ02lw-Oi` saja
(tanpa `?usp`). Sudah diuji langsung: folder tujuan ("CV Wa Chatbot") dicek
dan dikonfirmasi ADA, dan service account
(`wa-chatbot-cv-777@trusty-drive-508807-e4.iam.gserviceaccount.com`) SUDAH
punya akses "writer" ke folder itu — jadi begitu `.env` diperbaiki, upload
seharusnya langsung berfungsi tanpa perlu langkah lain. Sebuah folder+file
tes dibuat lalu dihapus lagi untuk memverifikasi ini.

Kalau nanti perlu ganti folder tujuan lagi: copy HANYA bagian ID dari URL
folder Drive (`https://drive.google.com/drive/folders/<ID INI SAJA>`),
JANGAN ikut menyalin `?usp=sharing` atau parameter apapun setelah ID-nya.

### SOP resmi tim GSM (General Skilled Migration)/Working Visa Team

User mengunggah dokumen SOP resmi tim ("GSM_Flow_-_WA_Customer_Service_.pdf",
18 halaman) yang menetapkan standar baku untuk alur CS kategori visa kerja
(Skilled Migration & Employer Sponsored — disebut "Working Visa Team" di
dokumen). Dokumen ini dipicu oleh laporan bug: **bot masih menawarkan/
mengajukan konsultasi SEBELUM initial assessment dilakukan sama sekali**,
padahal fitur initial assessment (Priority 2, 2026-09-14) sudah ada —
akar masalahnya fitur itu HANYA instruksi prompt ("gali dulu secara
bertahap"), bukan dipaksakan di kode, jadi Claude tetap bisa "melompat"
ke penawaran konsultasi.

**Isi SOP (ringkas, lihat `data/assessment-checklists.json` key
`workingVisaSop` untuk detail lengkap)**:
- Alur baku: Client Enquiry → General Information → Request CV/Dokumen →
  Initial Screening/Assessment → Determine Next Step → Consultation (kalau
  perlu).
- 3 jalur (Path A/B/C) tergantung kesiapan & kelengkapan info client.
- **11 pertanyaan initial assessment baku** (umur, pendidikan, tes bahasa
  Inggris, pengalaman kerja, lokasi, visa saat ini, kerabat di Australia,
  ringkasan case, riwayat travel, riwayat refusal/cancellation/overstay,
  status sponsor employer) + **8 dokumen baku** yang perlu diminta (passport,
  CV, ijazah, referensi kerja, skill assessment, sertifikat bahasa Inggris,
  visa grant letter, visa refusal letter).
- CS **dilarang** menyimpulkan eligibility pasti, menentukan visa
  subclass/ANZSCO/skill assessing authority/migration pathway — itu
  wewenang RMA.
- **Wording yang dilarang keras**: "tidak eligible", "not eligible", "tidak
  bisa assist", "cannot assist", dkk. Pakai alternatif: "saat ini masih
  limited", "berdasarkan informasi yang tersedia saat ini, belum memenuhi
  kriteria umum", dst.

**Implementasi (pola yang sama dengan fix gate email+CV 2026-09-16/17 —
instruksi prompt saja TERBUKTI tidak cukup untuk aturan yang benar-benar
wajib, jadi dipaksakan di kode)**:
- `data/assessment-checklists.json`: blok baru `workingVisaSop` (isi SOP
  lengkap) + flag `sopEnforced: true` di kategori `skilled-migration` &
  `employer-sponsored`.
- `src/memory.js`: field permanen baru `workingVisaAssessmentAskedAt` per
  kontak + fungsi `markWorkingVisaAssessmentAsked(jid)` — mencatat SEKALI
  initial assessment baku sudah pernah ditampilkan ke kontak itu, permanen
  (tidak hilang walau bot restart/lanjut chat lama kemudian).
- `src/answer.js`:
  - `sopAssessmentBlocked` dihitung DETERMINISTIK: `true` selama
    `!(assessmentAsked && hasCv)` untuk kategori `sopEnforced` — SELAMA ini
    `true`, kode **sama sekali tidak menyiapkan** data fee table/jadwal
    RMA/link booking ke prompt Claude (bukan cuma "diinstruksikan supaya
    tidak dipakai"), apapun kata kunci konsultasi yang terdeteksi di pesan
    pelanggan.
  - `formatWorkingVisaSopForPrompt()`: begitu kategori ini terdeteksi untuk
    kontak yang belum pernah ditanya assessment-nya, balasan KALI ITU
    DIPAKSA memuat general info + 11 pertanyaan baku + minta dokumen,
    sekaligus dalam satu pesan (bukan dicicil 1-2 per balasan seperti
    checklist versi lama — ini sesuai contoh nyata di dokumen SOP tim).
  - Jaminan tambahan: kalau balasan Claude ternyata tidak menyebut
    permintaan CV sama sekali di tahap ini, baris pengingat otomatis
    ditambahkan di akhir pesan (diuji langsung ke Claude API — instruksi
    teks saja kadang masih terlewat untuk bagian ini).
  - Jaring pengaman output (pola sama seperti scrub link booking 2026-09-17):
    kalau balasan Claude tetap memuat link booking padahal gate SOP/email+CV
    aktif, ATAU memakai wording yang dilarang keras, balasan DIGANTI TOTAL
    dengan versi aman.
- `src/bot.js`: `contact.jid` & `contact.workingVisaAssessmentAsked` kini
  ikut dikirim ke `generateAnswer()` di kedua titik panggil (pesan teks biasa
  & dokumen CV).

**Sudah diuji**: skrip standalone (struktur JSON, round-trip
`memory.js`, formula gating di 4 skenario, isi instruksi prompt) — semua
PASS. Juga diuji langsung ke Claude API sungguhan (BUKAN simulasi) dengan 2
skenario nyata meniru laporan bug: (1) kontak baru langsung minta
konsultasi di visa kerja → bot sekarang benar-benar TIDAK menawarkan
konsultasi, langsung gali assessment lengkap + minta CV; (2) assessment
sudah pernah ditanyakan tapi CV belum masuk, pelanggan tetap minta
konsultasi → bot tetap menahan diri, minta CV & info tambahan dulu.
**MENUNGGU konfirmasi** dari pemakaian nyata di WhatsApp.

**Catatan**: SOP ini HANYA berlaku untuk kategori `skilled-migration` &
`employer-sponsored` (cakupan "Working Visa Team" di dokumen) — kategori
lain (partner-family, student, dst) TIDAK terpengaruh, tetap pakai
checklist lama yang disusun sendiri (belum ada SOP resmi untuk kategori
itu).

## Update 2026-11-24 (lanjutan): kalibrasi screening CV, link booking spesifik per RMA, generate Lead Insightly

Tiga perubahan tambahan di hari yang sama, setelah update SOP GSM di atas:

**1. Kalibrasi kriteria screening CV dengan contoh nyata** — user mengirim 3
CV nyata (chef/cook, arsitek+hospitality, lulusan Agricultural Science)
yang dikonfirmasi tim GSM sebagai "eligible untuk konsultasi". Temuan:
tidak satupun CV mencantumkan usia eksplisit, dan penilaian tim ternyata
HOLISTIK (kecocokan occupation + kualitas pengalaman + kualifikasi relevan
+ sinyal kesiapan), bukan checklist mekanis usia/pendidikan. Ditambahkan
`_catatanEligibilityKonsultasi` + `referenceExampleNotes` ke
`data/cv-screening-criteria.json`, dan `src/cv-screening.js` sekarang
menyisipkan catatan kalibrasi ini di awal prompt `screenCv()`.

**2. Link booking konsultasi SELALU spesifik per RMA** — sebelumnya kalau
pelanggan belum sebut RMA spesifik, bot memberi SATU link umum ("Our
Migration Agent"). Sekarang (`formatRmaSpecificLinksForPrompt()` di
`src/answer.js`) bot langsung menyarankan 2-3 RMA dengan jadwal terdekat +
link booking KHUSUS milik masing-masing RMA (RMA yang tidak melayani jenis
konsultasi tertentu otomatis di-skip). Link umum sekarang HANYA jadi upaya
terakhir kalau data Acuity benar-benar tidak tersedia. Urutan pengambilan
jadwal Acuity di `generateAnswer()` dibalik ke SEBELUM penyusunan link
booking supaya data jadwal bisa dipakai.

**3. Generate Lead otomatis ke Insightly** (`src/insightly.js`, BARU) —
setiap kontak yang ELIGIBLE untuk konsultasi (CV screening eligible=true,
ATAU bot baru saja menawarkan link booking RMA spesifik untuk kategori
visa apapun) otomatis dicatat sebagai Lead baru di Insightly: nama, email,
nomor WhatsApp (diambil otomatis dari JID), dan ringkasan keseluruhan
diskusi (diringkas oleh Claude, dipotong keras ke maksimal 5000 karakter
sebagai jaring pengaman). Dedupe permanen per kontak lewat
`leadGeneratedAt` di `memory.js` (`markLeadGenerated()`) — Lead cuma dibuat
SEKALI per kontak, tidak berulang di setiap pesan berikutnya. Proses
ringkasan + panggilan API Insightly dijalankan fire-and-forget (tidak
di-`await`) supaya tidak memperlambat balasan ke pelanggan, dan kalau
Insightly gagal/belum dikonfigurasi, bot tetap membalas normal seperti
biasa (pola sama dengan upload CV ke Google Drive).

**WAJIB diisi di `.env` sebelum fitur ini aktif** (lihat `.env.example`
untuk penjelasan lengkap):
```
INSIGHTLY_API_KEY=<API key dari Insightly: Settings > API>
INSIGHTLY_POD=<pod akun Anda, mis. na1/eu1/ap1/au1>
```
Kosongkan salah satu untuk menonaktifkan fitur ini sepenuhnya.

**Sudah diuji**: unit test `extractPhoneFromJid()` (format JID
`@s.whatsapp.net` & `@c.us`), `createInsightlyLead()` dengan `fetch`
di-mock (payload & auth header Basic terverifikasi benar), dan tes
end-to-end `generateAnswer()` sungguhan (CV eligible → Lead ter-generate
dengan payload benar, balasan ke pelanggan tetap terkirim normal).
**MENUNGGU verifikasi dengan API key Insightly ASLI milik user** — sandbox
sesi ini tidak punya akses ke akun Insightly sungguhan, jadi panggilan API
sesungguhnya (bukan mock) belum bisa dites dari sini. Setelah
`INSIGHTLY_API_KEY`/`INSIGHTLY_POD` diisi di produksi, cek tab "Leads" di
Insightly setelah ada pelanggan yang eligible untuk memastikan Lead
benar-benar masuk dengan field yang benar.

## Update 2026-11-27 (v12): PDF hasil scan tetap dianalisa + bot tidak lagi "diam" kalau error

- PDF yang teksnya tidak bisa diekstrak (hasil scan/foto) sekarang dikirim
  langsung ke Claude untuk dibaca (`analyzeScannedPdf()` di
  `src/cv-screening.js`). Kalau ternyata CV, isinya ditranskrip lalu tetap
  discreening seperti CV biasa.
- Kalau `generateAnswer()` gagal (error API sesaat, dll), pelanggan tetap
  menerima balasan fallback, tidak dibiarkan tanpa jawaban.
- Balasan dobel untuk file yang bukan CV sudah dihapus.

## Update 2026-12-01 (v13): kategori visa tidak hilang di tengah chat + link booking umum diganti link per RMA

**Bug yang diperbaiki** (dari log 2026-11-27, kontak Suma Antara, visa
kerja): pelanggan tanya "ada lagi gak dokumen yang dibutuhkan?" dan bot
menjawab "dokumen sudah cukup" plus memberi link booking UMUM
(`jadwalkan-konsultasi-visa`). Seharusnya bot mengingatkan dokumen yang
masih kurang dan memberi link booking KHUSUS per RMA. Ada tiga penyebab:

1. **Kategori visa hilang.** Kategori cuma ditebak dari 8 pesan terakhir
   pelanggan. Isi 8 pesan itu kiriman file, "halo kak", dan pertanyaan
   dokumen, tanpa kata kunci visa sama sekali. Akibatnya kategori jadi kosong,
   SOP GSM dan daftar dokumen yang kurang tidak dipakai.
   **Fix**: kategori visa sekarang disimpan PERMANEN per kontak
   (`visaCategory` di `data/conversations/*.json`, lewat
   `setContactVisaCategory()` di `src/memory.js`). Untuk kontak lama yang
   belum punya field ini, kategori ditebak SEKALI dari seluruh riwayat chat
   (pesan terbaru dulu), lalu langsung disimpan
   (`detectVisaCategoryFromFullConversation()` di `src/answer.js`).
   Screening CV di `src/bot.js` juga memakai kategori tersimpan ini.
2. **CV lama tidak terhitung sebagai dokumen.** Kontak yang mengirim CV
   sebelum pencatatan jenis dokumen ada (2026-11-26) tidak punya "cv" di
   `uploadedDocumentTypes`. **Fix**: kalau CV sudah tercatat diterima
   (`cvReceivedAt`), CV otomatis dihitung sebagai dokumen yang sudah ada.
3. **Link umum disalin dari riwayat chat.** Di pesan yang tidak memicu
   intent konsultasi, kode tidak menyiapkan link booking apapun, tapi Claude
   menyalin link umum dari balasan lamanya. Jaring pengaman link yang lama
   cuma aktif selama syarat email+CV belum terpenuhi. **Fix**: kalau gate
   sudah terpenuhi dan balasan memuat link umum (`jadwalkan-konsultasi-visa`
   atau link "Our Migration Agent") yang TIDAK sengaja disiapkan kode, link
   itu diganti dengan 2-3 RMA + jadwal terdekat + link khusus masing-masing
   (`buildRmaSpecificLinksBlock()` / `replaceGenericBookingLinks()` di
   `src/answer.js`). Kalau data Acuity tidak tersedia, link umum dibiarkan
   (memang upaya terakhir yang diizinkan).

**Sudah diuji** (Claude API & Acuity ditiru, BUKAN panggilan sungguhan):
- Replay pesan Suma 2026-11-27 dengan riwayat chat aslinya: kategori
  terdeteksi `employer-sponsored` dan tersimpan, prompt sekarang memuat
  "dokumen wajib yang belum diterima: Paspor, Ijazah/Sertifikat" (CV sudah
  terhitung), dan link umum di balasan diganti 3 link RMA spesifik.
- Acuity tidak terkonfigurasi: link umum tetap dipakai (tidak berubah).
- Kontak baru langsung minta konsultasi visa kerja: gate SOP tetap menahan
  link booking (tidak berubah).

**Catatan**: isi jawaban soal dokumen ("sudah cukup" vs mengingatkan dokumen
yang kurang) tetap bergantung pada Claude mengikuti instruksi prompt. Kode
sekarang menjamin instruksinya SELALU ada, tapi belum memaksa isi balasannya.
**MENUNGGU konfirmasi** dari pemakaian nyata di WhatsApp.

**Cara pasang**: extract zip ke `C:\Server\wa-chatbot` (timpa file lama).
Zip ini cuma berisi file yang berubah (`src/answer.js`, `src/bot.js`,
`src/memory.js`, `README.md`) dan TIDAK berisi `knowledge_base.json`, jadi
tidak perlu crawl ulang. Tidak ada dependency baru (tidak perlu
`npm install`). Lalu restart bot: `pm2 restart wa-chatbot`.

## Update 2026-12-01 (v14): sinkron statistik chat ke Leads Dashboard

Dashboard (Render) sekarang menampilkan funnel *Chat masuk → Qualified →
Lead di CRM → Sudah bayar konsultasi*. Dua angka pertama berasal dari bot,
jadi bot sekarang mengirim **statistik** tiap kontak ke database dashboard
(Supabase project "Chatbot", tabel `bot_contacts`). Pengirimannya langsung ke
database, tidak lewat dashboard, supaya data tidak hilang saat dashboard
Render sedang "tidur".

- **Yang dikirim**: nama, email, kategori visa, tanggal chat pertama/terakhir,
  jumlah pesan, status CV/screening/qualified/lead, ID Lead Insightly, jenis
  dokumen. **Isi percakapan TIDAK dikirim.**
- `src/dashboard-sync.js` (BARU): kirim otomatis setiap file kontak disimpan,
  ditunda 3 detik per kontak, fire-and-forget. Kalau database error atau
  belum diisi, bot tetap membalas normal.
- `src/memory.js`: field baru `userMessageCount`, `cvScreeningEligible`,
  `qualifiedAt`/`qualifiedReason`, `insightlyLeadId`.
- `src/answer.js`: kontak ditandai **qualified** saat syarat Lead terpenuhi
  (CV eligible ATAU bot menawarkan link booking RMA). ID Lead Insightly
  disimpan setelah Lead berhasil dibuat.
- `src/bot.js`: hasil screening CV disimpan.
- **Perbaikan v13**: penggantian link booking umum ke link per RMA sekarang
  dibatasi maksimal 15 detik. Jembatan Zapier Acuity bisa butuh sampai 2
  menit, dan pelanggan tidak boleh menunggu selama itu.

**Cara pasang**
1. Extract zip ke `C:\Server\wa-chatbot` (timpa file lama). Zip tidak berisi
   `knowledge_base.json`, jadi tidak perlu crawl ulang.
2. `npm install` (dependency baru: `pg`).
3. Tambahkan baris ini di `.env` (zip ini tidak menyentuh `.env`/`.env.example` Anda): `DASHBOARD_DATABASE_URL=<connection string Supabase project
   "Chatbot", sama dengan DATABASE_URL dashboard di Render>`.
4. Kirim kontak lama sekali: `npm run dashboard:sync`. Kontak lama yang belum
   punya kategori visa akan ditebak dari riwayat chatnya, dan kontak yang
   sudah jadi Lead dihitung sebagai qualified.
5. `pm2 restart wa-chatbot`.

**Sudah diuji** (Postgres lokal): backfill 13 kontak asli dari
`data/conversations` berhasil semua (kategori visa terdeteksi untuk 8 kontak,
Suma Antara tercatat qualified + lead), sinkron otomatis setelah
`recordExchange()`/`markQualified()`/`setInsightlyLeadId()` masuk dalam 3
detik, dan bot tetap jalan normal tanpa `DASHBOARD_DATABASE_URL`.

## Update 2026-12-01 (v15): perbaikan error 405 saat pairing/scan QR ulang

**Masalah**: folder `auth_session` kosong (sesi lama hilang), jadi bot harus
pairing ulang. Tapi WhatsApp menolak setiap percobaan dengan
`Koneksi terputus (kode 405)`, QR tidak pernah muncul, dan bot menyambung
ulang tanpa jeda puluhan kali per menit.

**Penyebab**: Baileys 6.7.24 mengaku sebagai klien "Platform WEB" dengan
versi protokol dari file GitHub Baileys. Kombinasi itu sekarang ditolak
WhatsApp untuk pairing perangkat BARU. Sesi yang sudah tersambung tidak
terpengaruh, jadi masalahnya baru terasa saat sesi hilang.

**Perbaikan**:
- `scripts/patch-baileys.mjs` (BARU): tambalan kecil di file Baileys
  (`lib/Utils/validate-connection.js`) yang mengganti platform jadi MACOS.
  Dijalankan otomatis setiap bot start. Manual: `npm run patch:baileys`.
- `src/main.js` (BARU): titik masuk bot (`npm start` & pm2). Menjalankan
  tambalan dulu, baru memuat `src/bot.js`. `ecosystem.config.cjs` sekarang
  menjalankan `src/main.js`.
- `src/bot.js`: versi protokol diambil langsung dari web.whatsapp.com,
  identitas browser macOS, detail error 405 dicatat ke log, dan jeda
  menyambung ulang bertambah (3 → 6 → 12 → 24 → 48 → 60 detik) supaya nomor
  WhatsApp tidak kena pembatasan karena spam percobaan koneksi.
- Pengaturan baru di `.env` (opsional, semuanya punya default yang sudah
  teruji): `WA_PLATFORM` (MACOS/WEB), `WA_VERSION` (mis. `2,3000,1033893291`),
  `WA_BROWSER` (macos/ubuntu/windows/legacy).

**Sudah diuji** (2026-12-01, dari server uji, sesi kosong):
- Konfigurasi LAMA (platform WEB, versi 2.3000.1043857760, browser lama):
  ditolak 405 berulang, persis seperti di server ONEderland.
- Konfigurasi v15 (platform MACOS, versi dari web.whatsapp.com
  2.3000.1056658690, browser macOS): **QR muncul**.

**Cara pasang**
1. Extract zip ke `C:\Server\wa-chatbot` (timpa file lama).
2. `pm2 delete wa-chatbot` (wajib `delete`, bukan `restart`, karena file
   yang dijalankan pm2 berubah ke `src/main.js`).
3. `npm start` lalu scan QR dengan HP nomor WhatsApp bisnis
   (WhatsApp → Perangkat tertaut → Tautkan perangkat). Tunggu sampai muncul
   "✅ Terhubung ke WhatsApp", lalu tekan Ctrl+C.
4. `pm2 start ecosystem.config.cjs` lalu `pm2 save`.

## Update 2026-12-01 (v16): initial assessment SOP, bahasa konsisten, nomor WA & email di Insightly

Keluhan dari tes pemilik bisnis 2026-12-01 (kontak Salsabila):

1. **Initial assessment SOP tidak jalan.** Ada dua sebab:
   - Pesan "mau kerja" tidak cocok kata kunci kategori visa manapun, jadi SOP
     Working Visa Team tidak aktif. Bot langsung menawarkan booking, bilang CV
     tidak perlu, dan menyebut harga dalam Rupiah karangan.
     **Fix**: kategori baru `working-visa-general` ("Visa Kerja (jenis belum
     spesifik)") di `data/assessment-checklists.json`, berisi kata kunci umum
     (mau kerja, cari kerja, kerja di Australia, job offer, work visa, dst)
     dengan aturan SOP yang sama dengan Skilled/Employer Sponsored. Kategori
     spesifik (189, 482, working holiday, dst) tetap menang, dan kategori
     umum tidak menimpa kategori spesifik yang sudah tersimpan. Urutan juga
     diperbaiki: "visa kerja liburan" sekarang terbaca Working Holiday.
   - Walau kategori terdeteksi, Claude (Haiku) bisa mengabaikan instruksi
     dan cuma membalas "Halo! Ada yang bisa dibantu?".
     **Fix**: pesan initial assessment sekarang DISUSUN KODE
     (`buildInitialAssessmentMessage()` di `src/answer.js`): pembuka singkat
     dari Claude, lalu persyaratan umum, 11 pertanyaan, dan permintaan CV &
     email. Ada versi Indonesia dan Inggris yang bersih
     (`initialAssessmentQuestionsId/En` di `data/assessment-checklists.json`).
     Kalau tim mengubah pertanyaan, ubah KEDUA daftar itu.
2. **Bahasa campur & tanda pisah.** `src/language.js` (BARU):
   - Bahasa pelanggan dideteksi (Indonesia/Inggris), lalu aturan bahasa yang
     tegas masuk ke prompt.
   - Setelah Claude membalas, balasan dicek terhadap daftar istilah Inggris
     (untuk pelanggan Indonesia) atau kata Indonesia (untuk pelanggan
     Inggris), plus nominal Rupiah. Kalau ada, balasan otomatis DITULIS ULANG
     oleh Claude (link & email dilindungi; kalau ada yang hilang, balasan
     asli yang dipakai). Matikan dengan `LANGUAGE_REWRITE=off` di `.env`.
   - Tanda pisah penyambung ("—", "–", " - ") diganti koma, bullet "-" jadi
     "•", dan rentang harga "A$150–A$450" jadi "A$150 sampai A$450". Tanda
     hubung di dalam kata (cari-cari) dan link tidak diubah.
   - Istilah yang SENGAJA dibolehkan: CV, email, WhatsApp, online, link, RMA,
     IELTS/PTE/TOEFL, nama resmi visa & nomor subclass. Daftar ada di
     `EN_JARGON` / `ALLOWED_PROPER_NAMES` di `src/language.js`.
3. **Nomor WA di Insightly salah.** JID `...@lid` (mis. `75312352198798@lid`)
   BUKAN nomor telepon, melainkan ID internal WhatsApp, dan itulah yang dulu
   terkirim ke Insightly.
   **Fix**: `src/bot.js` sekarang menyimpan nomor ASLI dari `msg.key.senderPn`
   (dikirim WhatsApp bersama pesan), dari event `chats.phoneNumberShare`,
   atau dari nomor yang ditulis pelanggan sendiri. Nomor disimpan di
   `phone` (memory.js) dan dipakai untuk Lead & dashboard. Kalau belum
   diketahui, field telepon Lead DIKOSONGKAN (bukan diisi nomor yang salah).
   Kontak lama tetap kosong sampai pelanggan itu mengirim pesan lagi.
4. **Lead tanpa email.** Email sekarang WAJIB untuk SEMUA kategori sebelum
   link booking diberikan. Bot meminta email dulu, dan begitu email (dan CV,
   untuk visa kerja) masuk, link jadwal langsung dikirim tanpa pelanggan
   perlu minta ulang (`bookingPendingEmail` di memory.js). Lead Insightly
   hanya dibuat kalau email sudah ada. Kontak yang qualified tapi emailnya
   menyusul tetap dibuatkan Lead begitu email masuk.

**Sudah diuji** (Claude API, Acuity, Insightly ditiru): replay percakapan
Salsabila menghasilkan kategori `working-visa-general` dan initial assessment
lengkap di balasan pertama. Permintaan booking tanpa email/CV ditahan, dan
setelah email + CV masuk, link jadwal langsung diberikan. Lead terkirim dengan
EMAIL `salsabila.f@gmail.com` dan PHONE `+6281298765432` (dari senderPn).
Deteksi kategori diuji untuk 8 contoh kalimat, dan fungsi tanda pisah/bahasa
diuji dengan balasan asli Salsabila. Penulisan ulang bahasa oleh Claude
sungguhan BELUM diuji (perlu API key asli). Cek log `[language]` setelah
dipasang.

**Cara pasang**: extract zip ke `C:\Server\wa-chatbot` (timpa), lalu
`pm2 restart wa-chatbot`. Tidak ada dependency baru.

## Update 2026-12-02 (v17): pengaman crawl ulang otomatis harian

Fitur crawl ulang otomatis (`src/auto-crawl.js`) sudah ada sejak lama,
tapi belum aktif. Sebelum diaktifkan setiap hari, `src/crawler.js` diberi dua
pengaman:
- **Tolak hasil crawl yang menyusut drastis.** Kalau crawl hanya dapat
  kurang dari 60% jumlah halaman crawl sebelumnya (dan sebelumnya minimal 10
  halaman), hasilnya TIDAK disimpan dan knowledge base lama tetap dipakai
  (exit code 2, tercatat di log `[auto-crawl]`). Ini mencegah knowledge base
  rusak kalau website sedang lambat atau down saat jam crawl. Lewati
  pengaman dengan `--force` kalau jumlah halaman website memang sengaja
  dikurangi: `node src/crawler.js https://www.onederland.com.au --force`.
- **Simpan secara atomic.** Hasil ditulis ke file sementara lalu diganti
  nama, supaya bot tidak pernah membaca knowledge base setengah jadi.

**Sudah diuji**: knowledge base berisi 66 halaman, crawl dibatasi 5 halaman,
hasilnya ditolak dan knowledge base tetap 66 halaman.

**Cara mengaktifkan crawl harian** (tambahkan di `.env`):
```
AUTO_CRAWL_ENABLED=true
AUTO_CRAWL_HOUR=3
```
Lalu `pm2 restart wa-chatbot`. Crawl jalan setiap hari jam 03:00 menurut
jam komputer server, dan bot langsung memakai data baru tanpa restart.
Opsional: `AUTO_CRAWL_URL`, `AUTO_CRAWL_DEPTH` (default 3),
`AUTO_CRAWL_MAX` (default 150 halaman).
#   W A _ C h a t b o t  
 
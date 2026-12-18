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

  patchLidPnDecryptRetry(pkgDir, quiet);
  redactSignalSessionLogs(pkgDir, quiet);
  return wanted;
}

// Baileys 6.7.x can receive a stanza addressed by LID while the Signal session
// is stored under its paired phone-number JID (or the reverse). Retry once
// using WhatsApp's paired identity before treating it as undecryptable.
function patchLidPnDecryptRetry(pkgDir, quiet) {
  const file = path.join(pkgDir, "lib", "Utils", "decode-wa-message.js");
  if (!fs.existsSync(file)) return;

  const source = fs.readFileSync(file, "utf-8");
  if (source.includes("CODEX_LID_PN_DECRYPT_RETRY")) return;

  const decryptCall = /msgBuffer = await repository\.decryptMessage\(\{\s*jid: user,\s*type: e2eType,\s*ciphertext: content\s*\}\);/;
  if (!decryptCall.test(source)) {
    if (!quiet) console.warn("[patch-baileys] Titik decryptMessage tidak dikenali; fallback LID/PN tidak diterapkan.");
    return;
  }

  const retryBlock = `// CODEX_LID_PN_DECRYPT_RETRY
                                try {
                                    msgBuffer = await repository.decryptMessage({
                                        jid: user,
                                        type: e2eType,
                                        ciphertext: content
                                    });
                                }
                                catch (primaryError) {
                                    const pairedJid = isJidGroup(sender)
                                        ? (isLidUser(user) ? attrs.participant_pn : attrs.participant_lid)
                                        : (isLidUser(user) ? attrs.sender_pn : attrs.sender_lid);
                                    if (!pairedJid || pairedJid === user) {
                                        throw primaryError;
                                    }
                                    try {
                                        msgBuffer = await repository.decryptMessage({
                                            jid: pairedJid,
                                            type: e2eType,
                                            ciphertext: content
                                        });
                                    }
                                    catch {
                                        throw primaryError;
                                    }
                                }`;
  fs.writeFileSync(file, source.replace(decryptCall, retryBlock), "utf-8");
  if (!quiet) console.log("[patch-baileys] Fallback decrypt LID/PN diterapkan.");
}

// libsignal's debug output serializes full ratchet sessions (including key
// material) and prints a stack trace for every failed decrypt. Redact session
// dumps and rate-limit repetitive decrypt warnings to protect logs and disk.
function redactSignalSessionLogs(pkgDir, quiet) {
  const signalDir = path.resolve(pkgDir, "..", "..", "libsignal", "src");
  const recordFile = path.join(signalDir, "session_record.js");
  if (fs.existsSync(recordFile)) {
    let source = fs.readFileSync(recordFile, "utf-8");
    source = source
      .replace('console.warn("Session already closed", session);', 'console.warn("Session already closed (details redacted).");')
      .replace('console.info("Closing session:", session);', 'console.info("Closing session (details redacted).");')
      .replace('console.info("Opening session:", session);', 'console.info("Opening session (details redacted).");');
    fs.writeFileSync(recordFile, source, "utf-8");
  }

  const cipherFile = path.join(signalDir, "session_cipher.js");
  if (!fs.existsSync(cipherFile)) return;
  const source = fs.readFileSync(cipherFile, "utf-8");
  if (source.includes("CODEX_RATE_LIMITED_DECRYPT_WARNING")) return;
  const noisyDecryptLogs = /console\.error\("Failed to decrypt message with any known session\.\.\."\);\s*for \(const e of errs\) \{\s*console\.error\("Session error:" \+ e, e\.stack\);\s*\}/;
  if (!noisyDecryptLogs.test(source)) {
    if (!quiet) console.warn("[patch-baileys] Blok log dekripsi libsignal tidak dikenali; log tidak diubah.");
    return;
  }
  const conciseWarning = `// CODEX_RATE_LIMITED_DECRYPT_WARNING
        const now = Date.now();
        if (!globalThis.__waChatbotLastDecryptWarningAt || now - globalThis.__waChatbotLastDecryptWarningAt > 60000) {
            globalThis.__waChatbotLastDecryptWarningAt = now;
            console.warn("[libsignal] Message decryption failed; repeated warnings are suppressed for 60 seconds.", errs[0]?.message || "Unknown decryption error");
        }`;
  fs.writeFileSync(cipherFile, source.replace(noisyDecryptLogs, conciseWarning), "utf-8");
  if (!quiet) console.log("[patch-baileys] Log dekripsi libsignal diringkas dan dibatasi.");
}

// Windows: huruf besar/kecil path bisa beda ("c:\\server" vs "C:\\Server").
const norm = (p) => (process.platform === "win32" ? path.resolve(p).toLowerCase() : path.resolve(p));
const isDirectRun = Boolean(process.argv[1]) && norm(process.argv[1]) === norm(fileURLToPath(import.meta.url));
if (isDirectRun) patchBaileys();

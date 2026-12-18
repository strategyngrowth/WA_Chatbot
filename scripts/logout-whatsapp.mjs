import "dotenv/config";
import fs from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import pino from "pino";

const require = createRequire(import.meta.url);
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  fetchLatestWaWebVersion,
  Browsers,
} = require("@whiskeysockets/baileys");

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const authDir = path.resolve(projectRoot, "auth_session");
const pm2AppName = "wa-chatbot";
const isWindows = process.platform === "win32";

function runPm2(args) {
  const result = spawnSync(isWindows ? "pm2.cmd" : "pm2", args, {
    cwd: projectRoot,
    stdio: "inherit",
    shell: isWindows,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`PM2 command failed: pm2 ${args.join(" ")}`);
  }
}

async function resolveVersion() {
  const forced = (process.env.WA_VERSION || "")
    .split(/[, .]+/)
    .map(Number)
    .filter((n) => Number.isFinite(n) && n > 0);
  if (forced.length === 3) return forced;

  try {
    const latest = await Promise.race([
      fetchLatestWaWebVersion({ timeout: 8000 }),
      new Promise((resolve) => setTimeout(() => resolve(null), 9000)),
    ]);
    if (latest?.isLatest && Array.isArray(latest.version)) return latest.version;
  } catch {
    // Pakai fallback Baileys jika endpoint WhatsApp Web tidak tersedia.
  }
  return (await fetchLatestBaileysVersion()).version;
}

function resolveBrowser() {
  const choice = (process.env.WA_BROWSER || "macos").toLowerCase();
  if (choice === "ubuntu") return Browsers.ubuntu("Chrome");
  if (choice === "windows") return Browsers.windows("Chrome");
  if (choice === "legacy") return ["WA Chatbot KB", "Chrome", "1.0.0"];
  return Browsers.macOS("Chrome");
}

function waitForSocketOpen(sock, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Timeout menunggu koneksi WhatsApp terbuka.")), timeoutMs);
    sock.ev.on("connection.update", ({ connection, qr, lastDisconnect }) => {
      if (connection === "open") {
        clearTimeout(timeout);
        resolve();
      } else if (qr) {
        clearTimeout(timeout);
        reject(new Error("Sesi belum tertaut. Tidak ada logout yang dikirim."));
      } else if (connection === "close") {
        clearTimeout(timeout);
        reject(lastDisconnect?.error || new Error("Koneksi WhatsApp tertutup sebelum logout."));
      }
    });
  });
}

function waitForLoggedOut(sock, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("WhatsApp belum mengonfirmasi logout.")), timeoutMs);
    sock.ev.on("connection.update", ({ connection, lastDisconnect }) => {
      if (connection !== "close") return;
      clearTimeout(timeout);
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      if (statusCode === DisconnectReason.loggedOut) resolve();
      else reject(lastDisconnect?.error || new Error("WhatsApp menutup koneksi tanpa mengonfirmasi logout."));
    });
  });
}

async function unlinkWhatsApp() {
  const { state, saveCreds } = await useMultiFileAuthState(authDir);
  if (!state.creds.me?.id) {
    console.log("Tidak ada sesi WhatsApp tertaut. Membersihkan auth_session yang kosong.");
    await fs.rm(authDir, { recursive: true, force: true });
    return;
  }

  const sock = makeWASocket({
    version: await resolveVersion(),
    auth: state,
    logger: pino({ level: "silent" }),
    printQRInTerminal: false,
    browser: resolveBrowser(),
  });
  sock.ev.on("creds.update", saveCreds);

  try {
    await waitForSocketOpen(sock);
    const loggedOut = waitForLoggedOut(sock);
    try {
      await sock.logout("User requested WhatsApp unlink");
    } catch (err) {
      await loggedOut.catch(() => {});
      throw err;
    }
    await loggedOut;
    await fs.rm(authDir, { recursive: true, force: true });
    console.log("WhatsApp sudah melepas perangkat tertaut dan auth_session sudah dibersihkan.");
  } catch (err) {
    try {
      sock.end(err);
    } catch {
      // Socket mungkin sudah tertutup.
    }
    throw err;
  }
}

async function main() {
  process.chdir(projectRoot);
  const resolvedAuthDir = path.resolve(projectRoot, "auth_session");
  if (resolvedAuthDir !== authDir || path.dirname(authDir) !== projectRoot) {
    throw new Error("Lokasi auth_session tidak sesuai; proses dibatalkan.");
  }

  let pm2Stopped = false;
  try {
    runPm2(["stop", pm2AppName]);
    pm2Stopped = true;
    await unlinkWhatsApp();
  } finally {
    if (pm2Stopped) {
      runPm2(["restart", pm2AppName]);
      console.log("Bot dimulai kembali. Scan QR baru dari pm2 logs wa-chatbot.");
    }
  }
}

main().catch((err) => {
  console.error(`[whatsapp:logout] ${err.message}`);
  process.exitCode = 1;
});

// Bot WhatsApp auto-reply berbasis knowledge base website.
// Koneksi ke WhatsApp pakai Baileys (scan QR code, seperti WhatsApp Web).
// Jawaban dihasilkan oleh Claude, dibatasi hanya dari data/knowledge_base.json.
//
// Jalankan:  npm start   (lalu scan QR code yang muncul di terminal)

import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import qrcode from "qrcode-terminal";
import pino from "pino";
import NodeCache from "node-cache";
import { generateAnswer, detectVisaCategory } from "./answer.js";
import { knowledgeBaseStats } from "./retrieval.js";
import {
  getContactContext,
  recordExchange,
  recordAssistantMessage,
  markCvReceived,
  setContactEmail,
  markDocumentUploaded,
  setCvScreeningResult,
  setContactPhone,
} from "./memory.js";
import { startAutoCrawlSchedule } from "./auto-crawl.js";
import { logger } from "./logger.js";
import { startHeartbeat, stopHeartbeat, isHeartbeatConfigured } from "./heartbeat.js";
import {
  extractCvText,
  isSupportedCvFile,
  isImageFile,
  screenCv,
  classifyDocumentType,
  classifyDocumentTypeFromImage,
  analyzeScannedPdf,
} from "./cv-screening.js";
import { uploadDocumentToDrive, isDriveConfigured } from "./drive.js";
import {
  getActiveTicketForJid,
  getActiveTicketsByConsultantJid,
  closeCaseTicketByTicketId,
  getPendingTicketClosureNotifications,
  markTicketClosureNotificationSent,
} from "./dashboard-sync.js";

const require = createRequire(import.meta.url);
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  fetchLatestWaWebVersion,
  Browsers,
  downloadMediaMessage,
} = require("@whiskeysockets/baileys");

let consecutiveFailures = 0;
let loggedVersionInfo = false;
let caseClosurePollInterval = null;
let caseClosurePollInProgress = false;

const CLIENT_CASE_CLOSED_MESSAGE =
  "Terima kasih, penanganan kasus Anda oleh case manager telah selesai. Chatbot kami siap membantu Anda kembali jika ada pertanyaan lain 🙏";

async function resolveWaVersion() {
  const forced = (process.env.WA_VERSION || "")
    .split(/[,.\s]+/)
    .map(Number)
    .filter((n) => Number.isFinite(n) && n > 0);
  if (forced.length === 3) return { version: forced, source: "WA_VERSION di .env" };
  try {
    const web = await Promise.race([
      fetchLatestWaWebVersion({ timeout: 8000 }),
      new Promise((resolve) => setTimeout(() => resolve(null), 9000)),
    ]);
    if (web?.isLatest && Array.isArray(web.version)) {
      return { version: web.version, source: "web.whatsapp.com" };
    }
  } catch {
    // lanjut ke fallback
  }
  const { version } = await fetchLatestBaileysVersion();
  return { version, source: "daftar versi Baileys (fallback)" };
}

function resolveBrowser() {
  const choice = (process.env.WA_BROWSER || "macos").toLowerCase();
  if (choice === "ubuntu") return Browsers.ubuntu("Chrome");
  if (choice === "windows") return Browsers.windows("Chrome");
  if (choice === "legacy") return ["WA Chatbot KB", "Chrome", "1.0.0"];
  return Browsers.macOS("Chrome");
}

process.stdout.on("error", (err) => {
  if (err && err.code === "EPIPE") return;
  throw err;
});
process.stderr.on("error", (err) => {
  if (err && err.code === "EPIPE") return;
  throw err;
});

process.on("unhandledRejection", (reason) => {
  logger.error("[bot] Unhandled promise rejection (diabaikan, bot tetap jalan):", reason);
});
process.on("uncaughtException", (err) => {
  logger.error("[bot] Uncaught exception (diabaikan, bot tetap jalan):", err);
});

const LOCK_FILE = path.join(process.cwd(), ".bot.lock");

function isProcessAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function acquireSingleInstanceLock() {
  if (fs.existsSync(LOCK_FILE)) {
    const raw = fs.readFileSync(LOCK_FILE, "utf-8").trim();
    const existingPid = parseInt(raw, 10);
    if (existingPid && isProcessAlive(existingPid)) {
      logger.error(
        `[bot] BOT TIDAK DIJALANKAN: sudah ada proses bot lain yang aktif (PID ${existingPid}). Hentikan dulu proses lama itu sebelum menjalankan bot lagi.`
      );
      process.exit(1);
    }
  }
  fs.writeFileSync(LOCK_FILE, String(process.pid), "utf-8");

  const releaseLock = () => {
    try {
      if (fs.existsSync(LOCK_FILE) && fs.readFileSync(LOCK_FILE, "utf-8").trim() === String(process.pid)) {
        fs.unlinkSync(LOCK_FILE);
      }
    } catch {
      // non-kritikal
    }
  };
  process.on("exit", releaseLock);
  process.on("SIGINT", () => {
    releaseLock();
    process.exit(0);
  });
  process.on("SIGTERM", () => {
    releaseLock();
    process.exit(0);
  });
}

acquireSingleInstanceLock();

const AUTH_DIR = "./auth_session";
const ALLOW_GROUPS = (process.env.ALLOW_GROUPS || "false").toLowerCase() === "true";
const ALLOW_SELF_TEST = (process.env.ALLOW_SELF_TEST || "false").toLowerCase() === "true";
const IGNORE_JIDS = (process.env.IGNORE_JIDS || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const msgRetryCounterCache = new NodeCache();

const MESSAGE_DEBOUNCE_MS = parseInt(process.env.MESSAGE_DEBOUNCE_MS || "30000", 10);
const MESSAGE_MAX_WAIT_MS = parseInt(process.env.MESSAGE_MAX_WAIT_MS || "120000", 10);

const pendingBuffers = new Map();
const processingChains = new Map();
const botSentMessageIds = new Set();
const recentBotSentText = new Map();

function scheduleFlush(sock, jid) {
  const buf = pendingBuffers.get(jid);
  if (!buf) return;

  if (buf.debounceTimer) clearTimeout(buf.debounceTimer);

  const elapsed = Date.now() - buf.firstMessageAt;
  const remainingUntilMaxWait = MESSAGE_MAX_WAIT_MS - elapsed;

  if (remainingUntilMaxWait <= 0) {
    flushBuffer(sock, jid);
    return;
  }

  const waitMs = Math.min(MESSAGE_DEBOUNCE_MS, remainingUntilMaxWait);
  buf.debounceTimer = setTimeout(() => flushBuffer(sock, jid), waitMs);
}

function flushBuffer(sock, jid) {
  const buf = pendingBuffers.get(jid);
  if (!buf) return;
  pendingBuffers.delete(jid);
  if (buf.debounceTimer) clearTimeout(buf.debounceTimer);

  const combinedText = buf.texts.join("\n");
  const pushName = buf.pushName;

  const previous = processingChains.get(jid) || Promise.resolve();
  const current = previous
    .catch(() => {})
    .then(() => processCombinedMessage(sock, jid, combinedText, pushName))
    .finally(() => {
      if (processingChains.get(jid) === current) processingChains.delete(jid);
    });
  processingChains.set(jid, current);
}

const MAX_FORWARD_LINES = parseInt(process.env.MAX_FORWARD_LINES || "5", 10);
const MAX_FORWARD_CHARS = parseInt(process.env.MAX_FORWARD_CHARS || "1000", 10);

function formatRelevantClientPayload(rawText) {
  const lines = String(rawText || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const recentLines = lines.slice(-Math.max(1, MAX_FORWARD_LINES));
  const omittedCount = Math.max(0, lines.length - recentLines.length);

  let joined = recentLines.join("\n");
  if (joined.length > MAX_FORWARD_CHARS) {
    joined = `…${joined.slice(-(MAX_FORWARD_CHARS - 1))}`;
  }

  return omittedCount > 0
    ? `(${omittedCount} baris sebelumnya disembunyikan)\n${joined}`
    : joined;
}

const COMPLEX_CASE_RULES = [
  {
    reason: "KEYWORD_COMPLEX:refused",
    category: "refusal-cancellation-overstay",
    keywords: ["refused", "visa refused", "refusal"],
  },
  {
    reason: "KEYWORD_COMPLEX:ditolak",
    category: "refusal-cancellation-overstay",
    keywords: [
      "ditolak",
      "visa ditolak",
      "dibatalkan",
      "visa dibatalkan",
      "cancelled visa",
      "overstay",
      "kelebihan tinggal",
    ],
  },
  {
    reason: "KEYWORD_COMPLEX:tribunal",
    category: "tribunal-ministerial",
    keywords: [
      "tribunal",
      "aat",
      "art",
      "banding administratif",
      "ministerial intervention",
      "intervensi menteri",
    ],
  },
  {
    reason: "KEYWORD_COMPLEX:family-migration-matter",
    category: "family-immigration-matters",
    keywords: [
      "relationship breakdown during partner visa",
      "relationship ended while my partner visa",
      "hubungan berakhir saat visa partner",
      "domestic violence during partner visa",
      "family violence during partner visa",
      "kekerasan dalam rumah tangga saat proses visa partner",
      "partner visa sponsor died",
      "sponsor meninggal saat proses visa partner",
      "withdrawal of partner visa sponsorship",
      "withdrawn partner sponsorship",
      "pasangan menarik sponsorship visa partner",
      "de facto less than 12 months",
      "de facto kurang dari 12 bulan",
      "overlapping relationship",
      "late permanent partner visa",
      "late subclass 100",
      "late subclass 801",
      "section 48",
      "s48 bar",
      "schedule 3",
      "health waiver",
      "medical waiver",
      "waiver kesehatan",
      "character concern",
      "character issue",
      "criminal history",
      "riwayat kriminal",
      "freedom of information",
      "foi request",
      "permintaan foi",
      "false or misleading information",
      "misleading information in my visa application",
      "informasi palsu di aplikasi visa",
      "informasi palsu dalam aplikasi visa",
      "informasi menyesatkan dalam aplikasi visa",
      "delayed response to department request",
      "inadequate response to department request",
      "permintaan informasi department of home affairs",
      "take-over case",
      "takeover case",
      "take over case",
      "kasus take over",
      "ambil alih kasus",
      "work rights restriction bridging visa",
      "hak kerja bridging visa dibatasi",
      "bridging visa saya memiliki hak kerja terbatas",
    ],
  },
  {
    reason: "KEYWORD_COMPLEX:visa-status-legal-risk",
    category: "visa-status-legal-risk",
    keywords: [
      "visa saya sudah expired",
      "visa saya sudah kedaluwarsa",
      "visa saya sudah habis masa berlaku",
      "visa saya sudah tidak berlaku",
      "my visa has expired",
      "my visa expired",
      "saya unlawful di australia",
      "i am unlawful in australia",
      "saya harus keluar australia",
      "saya diminta keluar australia",
      "surat deportasi",
      "removal notice",
      "deportation notice",
      "ditahan imigrasi",
      "tahanan imigrasi",
      "immigration detention",
      "no further stay",
      "kondisi 8503",
      "condition 8503",
      "melanggar kondisi visa",
      "melanggar syarat visa",
      "breached my visa conditions",
      "breached a visa condition",
      "bekerja tanpa izin",
      "worked without permission",
      "criminal charge",
      "didakwa pidana",
      "gagal character test",
      "failed the character test",
      "informasi palsu di aplikasi visa",
      "dokumen palsu untuk visa",
      "false information in my visa application",
      "fake documents in my visa application",
      "pasangan saya menarik sponsor visa",
      "pasangan saya menarik sponsorship",
      "my partner withdrew sponsorship",
      "hubungan saya berakhir saat visa partner",
      "my relationship ended while my partner visa",
      "kekerasan dalam rumah tangga dan visa",
      "family violence and my visa",
      "bridging visa saya sudah expired",
      "bridging visa saya ditolak",
      "my bridging visa expired",
      "my bridging visa was refused",
      "bridging visa saya tidak berlaku",
    ],
  },
];

function detectComplexCase(rawText) {
  // Hanya periksa pesan masuk terbaru dari klien — jangan campur history atau balasan bot
  const normalized = String(rawText || "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

  if (!normalized) {
    return { isComplex: false, reason: null, category: null };
  }

  for (const rule of COMPLEX_CASE_RULES) {
    const matched = rule.keywords.some((kw) => {
      const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, "i").test(normalized);
    });

    if (matched) {
      return {
        isComplex: true,
        reason: rule.reason,
        category: rule.category,
      };
    }
  }

  return { isComplex: false, reason: null, category: null };
}

async function forwardClientActivityToConsultant(sock, activeTicket, clientJid, pushName, payloadSummary) {
  const consultantJid = activeTicket?.assigned_consultant_jid;
  if (!consultantJid) {
    logger.warn(
      `[tiket] Tiket ${activeTicket?.ticket_code || "-"} aktif untuk ${clientJid}, tapi assigned_consultant_jid kosong -- pesan tidak diteruskan.`
    );
    return;
  }

  const { name: savedName, phone: savedPhone } = getContactContext(clientJid);
  const clientName = pushName || savedName || "Tidak diketahui";
  const clientNumber =
    savedPhone ||
    (/@(s\.whatsapp\.net|c\.us)$/.test(clientJid) ? clientJid.split("@")[0] : null);
  const clientNumberDigits = normalizePhoneDigits(clientNumber);
  const clientWhatsAppLink = clientNumberDigits
    ? `https://wa.me/${clientNumberDigits}`
    : null;
  const latestActivity = String(payloadSummary || "").trim();
  if (latestActivity) {
    const lines = [
      `📨 *Pesan baru untuk tiket ${activeTicket.ticket_code}*`,
      `• *Nama klien:* ${clientName}`,
      `• *Nomor klien:* ${clientNumberDigits ? `+${clientNumberDigits}` : "Belum diketahui"}`,
      latestActivity,
    ];
    try {
      await sock.sendMessage(consultantJid, { text: lines.join("\n") });
      logger.log(
        `[tiket-forward] Pesan baru untuk tiket ${activeTicket.ticket_code} (${clientJid}) diteruskan ke ${consultantJid}.`
      );
    } catch (err) {
      logger.error(
        `[tiket-forward] Gagal meneruskan pesan ${clientJid} (tiket ${activeTicket.ticket_code}) ke ${consultantJid}:`,
        err
      );
    }
    return;
  }

  const caseSummary = activeTicket.case_summary?.trim();
  const caseManagerCategoryLabel = {
    family_visa: "Family Visa",
    working_visa: "Working Visa",
  }[activeTicket.case_manager_category];
  const lines = [
    `📩 *Tiket ${activeTicket.ticket_code}*`,
    `• *Nama klien:* ${clientName}`,
    `• *Nomor klien:* ${clientNumberDigits ? `+${clientNumberDigits}` : "Belum diketahui"}`,
    clientWhatsAppLink ? `• *Buka chat klien:* ${clientWhatsAppLink}` : null,
    caseManagerCategoryLabel ? `• *Kategori case manager:* ${caseManagerCategoryLabel}` : null,
    `• *Ringkasan keluhan:*`,
    caseSummary || "Belum tersedia.",
  ].filter((line) => line !== null);

  try {
    await sock.sendMessage(consultantJid, { text: lines.join("\n") });
    logger.log(
      `[tiket-forward] Tiket ${activeTicket.ticket_code} (${clientJid}) diteruskan ke ${consultantJid}.`
    );
  } catch (err) {
    logger.error(
      `[tiket-forward] Gagal meneruskan pesan ${clientJid} (tiket ${activeTicket.ticket_code}) ke ${consultantJid}:`,
      err
    );
  }
}

async function closeTicketAndReturnToBot(sock, activeTicket, senderJid, actorJid = senderJid) {
  const clientJid = activeTicket.contact_jid;
  const closedTicket = await closeCaseTicketByTicketId(
    activeTicket.id,
    `Closed via WA by ${actorJid}`,
    actorJid
  );

  if (!closedTicket) {
    await sock.sendMessage(senderJid, {
      text: `Gagal menutup tiket ${activeTicket.ticket_code} untuk ${clientJid}.`,
    });
    return;
  }

  await sock.sendMessage(senderJid, {
    text: `✅ Tiket *${closedTicket.ticket_code}* untuk klien *${clientJid}* telah ditutup (*CLOSED*). Percakapan klien dikembalikan ke mode *BOT*.`,
  });

  logger.log(
    `[tiket-close] Tiket ${closedTicket.ticket_code} (${clientJid}) ditutup oleh ${senderJid} -> mode BOT.`
  );
}

async function processPendingCaseClosureNotifications(sock) {
  if (caseClosurePollInProgress) return;
  caseClosurePollInProgress = true;

  try {
    const notifications = await getPendingTicketClosureNotifications();
    for (const notification of notifications) {
      try {
        await sock.sendMessage(notification.contact_jid, {
          text: CLIENT_CASE_CLOSED_MESSAGE,
        });
        const markedSent = await markTicketClosureNotificationSent(notification.id);
        if (!markedSent) {
          logger.warn(
            `[tiket-close-notify] Notifikasi penutupan tiket ${notification.ticket_code} terkirim tetapi status antrean tidak berubah.`
          );
          continue;
        }
        logger.log(
          `[tiket-close-notify] Pesan penutup untuk tiket ${notification.ticket_code} dikirim ke ${notification.contact_jid}.`
        );
      } catch (err) {
        logger.error(
          `[tiket-close-notify] Gagal mengirim pesan penutup tiket ${notification.ticket_code} ke ${notification.contact_jid}:`,
          err
        );
      }
    }
  } catch (err) {
    logger.error("[tiket-close-notify] Gagal memproses antrean notifikasi penutupan tiket:", err);
  } finally {
    caseClosurePollInProgress = false;
  }
}

function startCaseClosureNotificationPolling(sock) {
  if (caseClosurePollInterval) return;
  void processPendingCaseClosureNotifications(sock);
  caseClosurePollInterval = setInterval(
    () => void processPendingCaseClosureNotifications(sock),
    5000
  );
  caseClosurePollInterval.unref?.();
}

function stopCaseClosureNotificationPolling() {
  if (!caseClosurePollInterval) return;
  clearInterval(caseClosurePollInterval);
  caseClosurePollInterval = null;
}

async function findActiveTicketsForConsultant(consultantJid) {
  if (!consultantJid) return [];
  if (typeof getActiveTicketsByConsultantJid === "function") {
    return await getActiveTicketsByConsultantJid(consultantJid);
  }
  return [];
}

function normalizePhoneDigits(value) {
  let digits = String(value || "").replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("0")) digits = `62${digits.slice(1)}`;
  return digits;
}

async function handleConsultantTicketCommand(sock, senderJid, rawText, senderPhoneJid = null) {
  const trimmed = (rawText || "").trim();
  const commandMatch = trimmed.match(/^\/(?:done|close|close-ticket)\b(?:\s+(.+))?$/i);
  const closurePhraseMatch = trimmed.match(/\b(?:case|kasus)\s+sudah\s+selesai\b/i);
  if (!commandMatch && !closurePhraseMatch) return false;

  const consultantJid = senderPhoneJid || senderJid;
  const commandArgument = commandMatch?.[1]?.trim() || null;
  const commandIsTicketCode = /^TKT-/i.test(commandArgument || "");
  const commandPhoneMatch =
    commandArgument && !commandIsTicketCode
      ? commandArgument.match(/(?:\+|00)?\d[\d\s().-]{6,}\d/)
      : null;
  const specifiedTicketCode =
    commandArgument && !commandPhoneMatch ? commandArgument : null;
  let specifiedClientPhone = null;
  let activeTicket = null;

  if (closurePhraseMatch) {
    const phoneMatch = trimmed
      .slice(closurePhraseMatch.index + closurePhraseMatch[0].length)
      .match(/(?:\+|00)?\d[\d\s().-]{6,}\d/);
    specifiedClientPhone = normalizePhoneDigits(phoneMatch?.[0]);
    if (!specifiedClientPhone) {
      await sock.sendMessage(senderJid, {
        text: "Format penutupan: /done +nomor_klien (kirim secara privat ke bot).",
      });
      return true;
    }
  } else if (commandPhoneMatch) {
    specifiedClientPhone = normalizePhoneDigits(commandPhoneMatch[0]);
  }

  const assignedTickets = await findActiveTicketsForConsultant(consultantJid);
  if (specifiedClientPhone) {
    const matchingTickets = assignedTickets.filter((ticket) => {
      const { phone } = getContactContext(ticket.contact_jid);
      const ticketPhone = normalizePhoneDigits(
        ticket.contact_phone || phone || ticket.contact_jid
      );
      return ticketPhone === specifiedClientPhone;
    });

    if (matchingTickets.length === 1) {
      activeTicket = matchingTickets[0];
    } else if (matchingTickets.length > 1) {
      const listText = matchingTickets.map((ticket) => `• ${ticket.ticket_code}`).join("\n");
      await sock.sendMessage(senderJid, {
        text: `Ada beberapa tiket aktif untuk nomor tersebut. Kirim /done <kode_tiket>:\n${listText}`,
      });
      return true;
    } else {
      await sock.sendMessage(senderJid, {
        text: `Tidak ada tiket aktif yang ditugaskan ke akun Anda untuk nomor ${specifiedClientPhone}.`,
      });
      return true;
    }
  } else if (!specifiedTicketCode) {
    if (assignedTickets.length === 1) {
      activeTicket = assignedTickets[0];
    } else if (assignedTickets.length > 1) {
      const listText = assignedTickets
        .map((t) => `• ${t.ticket_code} → ${t.contact_jid}`)
        .join("\n");
      await sock.sendMessage(senderJid, {
        text: `Terdapat lebih dari 1 tiket aktif untuk Anda. Gunakan /done <kode_tiket>:\n${listText}`,
      });
      return true;
    } else {
      await sock.sendMessage(senderJid, {
        text: "Tidak ada tiket aktif yang ditugaskan ke akun Anda saat ini.",
      });
      return true;
    }
  } else {
    activeTicket =
      assignedTickets.find(
        (ticket) => ticket.ticket_code?.toLowerCase() === specifiedTicketCode.toLowerCase()
      ) || null;
  }

  if (!activeTicket || !["OPEN", "ASSIGNED"].includes(activeTicket.status)) {
    await sock.sendMessage(senderJid, {
      text: specifiedTicketCode
        ? `Tidak ada tiket aktif dengan kode ${specifiedTicketCode} yang ditugaskan ke akun Anda.`
        : "Tidak ada tiket aktif yang ditugaskan ke akun Anda saat ini.",
    });
    return true;
  }

  const assignedJid = activeTicket.assigned_consultant_jid;
  const senderJids = new Set([senderJid, senderPhoneJid].filter(Boolean));
  if (assignedJid && !senderJids.has(assignedJid)) {
    await sock.sendMessage(senderJid, {
      text: `Tiket ${activeTicket.ticket_code} ditugaskan ke case manager lain (${assignedJid}).`,
    });
    return true;
  }

  await closeTicketAndReturnToBot(sock, activeTicket, senderJid, consultantJid);
  return true;
}

async function handleSentTicketClosureCommand(sock, msg) {
  const rawText = getExtractedText(msg.message);
  const match = String(rawText || "").trim().match(/^\/done\s+(TKT-[A-Z0-9-]+)$/i);
  if (!match) return false;

  const clientJid = msg.key.remoteJid;
  if (
    !clientJid ||
    clientJid === "status@broadcast" ||
    clientJid.endsWith("@newsletter") ||
    clientJid.endsWith("@g.us")
  ) {
    logger.warn(`[tiket-close] Perintah /done ${match[1]} diabaikan: bukan chat langsung dengan klien.`);
    return true;
  }

  const activeTicket = await getActiveTicketForJid(clientJid);
  if (!activeTicket || !["OPEN", "ASSIGNED"].includes(activeTicket.status)) {
    logger.warn(
      `[tiket-close] Perintah /done ${match[1]} diabaikan: tidak ada tiket aktif untuk ${clientJid}.`
    );
    return true;
  }
  if (activeTicket.ticket_code?.toLowerCase() !== match[1].toLowerCase()) {
    logger.warn(
      `[tiket-close] Perintah /done ${match[1]} tidak cocok dengan tiket aktif ${activeTicket.ticket_code} untuk ${clientJid}.`
    );
    return true;
  }

  const closedTicket = await closeCaseTicketByTicketId(
    activeTicket.id,
    `Closed via client chat command /done by ${activeTicket.assigned_consultant_jid || "case_manager"}`,
    activeTicket.assigned_consultant_jid || "case_manager"
  );
  if (!closedTicket) {
    logger.warn(
      `[tiket-close] Tiket ${activeTicket.ticket_code} tidak berubah menjadi CLOSED; mungkin sudah ditutup sebelumnya.`
    );
    return true;
  }

  logger.log(
    `[tiket-close] Tiket ${closedTicket.ticket_code} (${clientJid}) ditutup lewat perintah di chat klien; notifikasi penutupan masuk antrean.`
  );

  if (closedTicket.assigned_consultant_jid) {
    try {
      await sock.sendMessage(closedTicket.assigned_consultant_jid, {
        text: `✅ Tiket *${closedTicket.ticket_code}* untuk klien *${clientJid}* telah ditutup (*CLOSED*). Notifikasi penutupan akan dikirim ke klien.`,
      });
    } catch (err) {
      logger.error(
        `[tiket-close] Tiket ${closedTicket.ticket_code} sudah ditutup, tetapi konfirmasi ke case manager gagal:`,
        err
      );
    }
  }

  return true;
}

async function processCombinedMessage(sock, jid, combinedText, pushName) {
  logger.log(
    `[gabungan] ${jid}${pushName ? ` (${pushName})` : ""}: ${combinedText.replace(/\n/g, " | ")}`
  );

  // Cek apakah kontak sedang memiliki tiket aktif sebelum mengirim status composing/AI
  const activeTicket = await getActiveTicketForJid(jid);
  if (
    activeTicket &&
    (activeTicket.status === "OPEN" || activeTicket.status === "ASSIGNED") &&
    activeTicket.assigned_consultant_jid
  ) {
    logger.log(
      `[tiket] Pesan dari ${jid} ditahan dari auto-reply AI (tiket=${activeTicket.ticket_code}, status=${activeTicket.status}, assignee=${activeTicket.assigned_consultant_name || activeTicket.assigned_consultant_jid || "-"}).`
    );
    const relevantPayload = formatRelevantClientPayload(combinedText);
    await forwardClientActivityToConsultant(sock, activeTicket, jid, pushName, relevantPayload);
    return;
  }
  if (activeTicket && (activeTicket.status === "OPEN" || activeTicket.status === "ASSIGNED")) {
    logger.warn(
      `[tiket] Tiket ${activeTicket.ticket_code} aktif tetapi belum punya case manager; pesan ${jid} tetap diteruskan ke chatbot agar tidak tertahan.`
    );
  }

  // Deteksi kasus kompleks hanya dari pesan terbaru (combinedText), bukan dari history/balasan bot
  const complexResult = detectComplexCase(combinedText);
  if (complexResult.isComplex) {
    logger.log(
      `[tiket-complex] Terdeteksi kasus kompleks dari ${jid} (${complexResult.reason}, kategori=${complexResult.category}) pada pesan terbaru saja.`
    );
    // Hubungkan ke fungsi pembuat tiket di src/dashboard-sync.js (status awal 'OPEN'/'ASSIGNED',
    // set conversation_mode kontak ke 'ASSIGNED_CONSULTANT', lalu teruskan ke case manager).
  }

  try {
    await sock.presenceSubscribe(jid);
    await sock.sendPresenceUpdate("composing", jid);
  } catch {
    // presence tidak kritikal, abaikan kalau gagal
  }

  try {
    const detectedEmail = extractEmail(combinedText);
    if (detectedEmail) setContactEmail(jid, detectedEmail);

    const {
      name: savedName,
      history,
      isReturning,
      cvReceived,
      email,
      workingVisaAssessmentAsked,
      leadGenerated,
      uploadedDocumentTypes,
      visaCategory,
      phone,
      qualifiedAt,
      bookingPendingEmail,
      insightlyLeadId,
      initialAssessment,
    } = getContactContext(jid);

    const typedPhone = phone ? null : extractPhoneNumber(combinedText);
    if (typedPhone) setContactPhone(jid, typedPhone);

    const contact = {
      jid,
      name: pushName || savedName,
      isReturning,
      cvReceived,
      email: detectedEmail || email,
      workingVisaAssessmentAsked,
      leadGenerated,
      uploadedDocumentTypes,
      visaCategory,
      phone: phone || typedPhone,
      qualifiedAt,
      bookingPendingEmail,
      insightlyLeadId,
      initialAssessment,
    };

    const answerResult = await generateAnswer(combinedText, history, contact);
    if (answerResult?.suppressedByTicket || !answerResult?.text) {
      await sock.sendPresenceUpdate("paused", jid);
      return;
    }

    if (answerResult.ticketOpened) {
      await forwardClientActivityToConsultant(
        sock,
        answerResult.ticketOpened,
        jid,
        pushName
      );
    }

    const reply = answerResult.text;
    recordExchange(jid, { name: pushName, userMessage: combinedText, botReply: reply });

    await sock.sendPresenceUpdate("paused", jid);
    await sock.sendMessage(jid, { text: reply });
    logger.log(`[keluar] ${jid}: ${reply}`);
  } catch (err) {
    logger.error(`[bot] Gagal memproses batch gabungan untuk ${jid}:`, err);
    try {
      await sock.sendMessage(jid, {
        text: "Maaf, sepertinya ada kendala teknis sesaat di sistem kami 🙏 Boleh dicoba kirim pesannya sekali lagi? Kalau masih belum ada balasan, tim kami akan segera membantu secara langsung.",
      });
    } catch {
      // non-kritikal
    }
  }
}

function getExtractedText(message) {
  if (!message) return null;
  if (message.conversation) return message.conversation;
  if (message.extendedTextMessage?.text) return message.extendedTextMessage.text;
  if (message.imageMessage?.caption) return message.imageMessage.caption;
  if (message.videoMessage?.caption) return message.videoMessage.caption;
  if (message.buttonsResponseMessage?.selectedDisplayText)
    return message.buttonsResponseMessage.selectedDisplayText;
  if (message.listResponseMessage?.title) return message.listResponseMessage.title;
  return null;
}

function unwrapMessage(message, depth = 0) {
  if (!message || depth > 5) return message;
  const wrapperKey = [
    "ephemeralMessage",
    "viewOnceMessage",
    "viewOnceMessageV2",
    "viewOnceMessageV2Extension",
    "documentWithCaptionMessage",
  ].find((key) => message[key]?.message);
  if (!wrapperKey) return message;
  return unwrapMessage(message[wrapperKey].message, depth + 1);
}

function getDocumentInfo(message) {
  if (!message) return null;
  const unwrapped = unwrapMessage(message);

  const doc = unwrapped?.documentMessage;
  if (doc) {
    return {
      mimeType: doc.mimetype || "application/octet-stream",
      fileName: doc.fileName || "file",
    };
  }

  const img = unwrapped?.imageMessage;
  if (img) {
    const mimeType = img.mimetype || "image/jpeg";
    const ext = mimeType.split("/")[1] || "jpg";
    return { mimeType, fileName: `foto.${ext}` };
  }

  return null;
}

const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;

function extractPhoneNumber(text) {
  const m = String(text || "").match(/(?:\+?\d[\d\s().-]{8,18}\d)/);
  if (!m) return null;
  let digits = m[0].replace(/\D/g, "");
  if (digits.startsWith("0")) digits = `62${digits.slice(1)}`;
  return digits.length >= 10 && digits.length <= 15 ? digits : null;
}

function extractEmail(text) {
  const match = text.match(EMAIL_REGEX);
  return match ? match[0] : null;
}

const CV_SCREENING_CATEGORIES = ["skilled-migration", "employer-sponsored"];
function detectVisaCategoryFromHistory(history, savedCategory) {
  const recentUserTexts = history
    .filter((m) => m.role === "user")
    .slice(-5)
    .map((m) => m.content)
    .join(" ");
  const fromHistory = detectVisaCategory(recentUserTexts);
  if (CV_SCREENING_CATEGORIES.includes(fromHistory)) return fromHistory;
  if (CV_SCREENING_CATEGORIES.includes(savedCategory)) return savedCategory;
  return fromHistory || "skilled-migration";
}

async function handleIncomingCvDocument(sock, jid, msg, pushName, docInfo) {
  if (!jid || jid === "status@broadcast" || jid.endsWith("@newsletter")) return;

  logger.log(
    `[cv] Dokumen masuk dari ${jid}${pushName ? ` (${pushName})` : ""}: ${docInfo.fileName} (${docInfo.mimeType})`
  );

  const previous = processingChains.get(jid) || Promise.resolve();
  const current = previous
    .catch(() => {})
    .then(() => processCvDocument(sock, jid, msg, pushName, docInfo))
    .finally(() => {
      if (processingChains.get(jid) === current) processingChains.delete(jid);
    });
  processingChains.set(jid, current);
}

const GENERIC_FILE_RECEIVED_REPLY = "Terima kasih, file nya sudah kami terima 🙏 Akan kami cek terlebih dahulu ya.";

async function processCvDocument(sock, jid, msg, pushName, docInfo) {
  const activeTicket = await getActiveTicketForJid(jid);
  if (
    activeTicket &&
    (activeTicket.status === "OPEN" || activeTicket.status === "ASSIGNED") &&
    activeTicket.assigned_consultant_jid
  ) {
    logger.log(
      `[tiket] File dari ${jid} masuk saat tiket ${activeTicket.ticket_code} aktif -- auto-reply bot ditahan.`
    );
    await forwardClientActivityToConsultant(
      sock,
      activeTicket,
      jid,
      pushName,
      `(Mengirim file: ${docInfo.fileName} | tipe: ${docInfo.mimeType})`
    );
    return;
  }

  let buffer;
  try {
    buffer = await downloadMediaMessage(msg, "buffer", {});
  } catch (err) {
    if (String(err?.message || "").includes("empty media key")) {
      logger.warn(`[cv] Lewati pesan media tanpa mediaKey dari ${jid}.`);
      return;
    }
    logger.error(`[bot] Gagal download dokumen CV dari ${jid}:`, err);
    try {
      await sock.sendMessage(jid, {
        text: "Maaf, kami gagal mengunduh file yang dikirim. Boleh dicoba kirim ulang?",
      });
    } catch {
      // non-kritikal
    }
    return;
  }

  try {
    await sock.sendMessage(jid, { text: GENERIC_FILE_RECEIVED_REPLY });
  } catch {
    // non-kritikal
  }

  let cvText = null;
  let classification;

  if (isSupportedCvFile(docInfo.mimeType, docInfo.fileName)) {
    try {
      const extracted = await extractCvText(buffer, docInfo.mimeType, docInfo.fileName);
      if (!extracted || extracted.length < 30) {
        throw new Error(
          "Teks hasil ekstraksi terlalu pendek/kosong (kemungkinan file hasil scan/foto tanpa teks asli)."
        );
      }
      cvText = extracted;
      classification = await classifyDocumentType(cvText);
    } catch (err) {
      logger.error(`[cv] Gagal ekstrak teks biasa dari file dari ${jid}:`, err);
      const lowerName = docInfo.fileName.toLowerCase();
      const isPdf = docInfo.mimeType === "application/pdf" || lowerName.endsWith(".pdf");
      if (isPdf) {
        try {
          const ocr = await analyzeScannedPdf(buffer);
          const ocrTextUsable = ocr.isCv && ocr.extractedText && ocr.extractedText.length >= 30;
          classification = {
            isCv: ocrTextUsable,
            documentType: ocr.documentType,
            reasoning: ocr.reasoning,
          };
          if (ocrTextUsable) cvText = ocr.extractedText;
          logger.log(
            `[cv] Analisa visual PDF (scan/foto) dari ${jid}: isCv=${classification.isCv}, jenis=${classification.documentType}. Alasan: ${ocr.reasoning}`
          );
        } catch (ocrErr) {
          logger.error(`[cv] Analisa visual PDF juga gagal untuk ${jid}:`, ocrErr);
          classification = {
            isCv: false,
            documentType: "lainnya",
            reasoning: "Ekstraksi teks maupun analisa visual gagal, file tetap disimpan apa adanya.",
          };
        }
      } else {
        classification = {
          isCv: false,
          documentType: "lainnya",
          reasoning: "Ekstraksi teks gagal (bukan PDF hasil scan), file tetap disimpan apa adanya.",
        };
      }
    }
  } else if (isImageFile(docInfo.mimeType, docInfo.fileName)) {
    classification = await classifyDocumentTypeFromImage(buffer, docInfo.mimeType);
  } else {
    classification = {
      isCv: false,
      documentType: "lainnya",
      reasoning: "Jenis file ini tidak bisa dianalisa otomatis, file tetap disimpan apa adanya.",
    };
  }

  const isPdfFile =
    docInfo.mimeType === "application/pdf" || docInfo.fileName.toLowerCase().endsWith(".pdf");
  if (classification.isCv && !isPdfFile) {
    classification = {
      ...classification,
      isCv: false,
      reasoning: "CV terdeteksi, tetapi format CV yang diwajibkan adalah PDF.",
    };
  }

  logger.log(
    `[cv] Klasifikasi dokumen dari ${jid}: isCv=${classification.isCv}, jenis=${classification.documentType}. Alasan: ${classification.reasoning}`
  );

  const trackedDocumentType =
    classification.documentType === "cv" && !classification.isCv
      ? "lainnya"
      : classification.documentType;
  if (isDriveConfigured()) {
    try {
      const uploadResult = await uploadDocumentToDrive({
        jid,
        pushName,
        buffer,
        fileName: docInfo.fileName,
        mimeType: docInfo.mimeType,
        documentType: trackedDocumentType,
      });
      logger.log(
        `[cv] Dokumen dari ${jid} berhasil diupload ke Drive sebagai "${uploadResult.fileName}": ${uploadResult.webViewLink || uploadResult.fileId}`
      );
    } catch (err) {
      logger.error(`[cv] Gagal upload dokumen dari ${jid} ke Google Drive (lanjut proses tanpa upload):`, err);
    }
  } else {
    logger.warn("[cv] Google Drive belum dikonfigurasi (lihat README) -- dokumen tidak diupload, hanya discreening.");
  }

  // Catat penerimaan WhatsApp secara terpisah dari keberhasilan penyimpanan
  // Drive agar kegagalan OAuth tidak membuat dokumen terus diminta ulang.
  markDocumentUploaded(jid, trackedDocumentType);

  if (!classification.isCv) {
    const { email, cvReceived } = getContactContext(jid);
    const documentNames = {
      passport: "paspor",
      ktp: "kartu identitas",
      "ijazah-sertifikat": "ijazah/sertifikat",
      "surat-referensi": "surat referensi kerja",
      "dokumen-visa": "dokumen visa",
    };
    const documentName = documentNames[classification.documentType] || "dokumen";
    let followUp = `Terima kasih, ${documentName} sudah kami terima.`;
    if (!cvReceived) {
      followUp += classification.documentType === "cv"
        ? " Kalau file tadi dimaksudkan sebagai CV, mohon kirim ulang CV terbaru dalam format PDF agar bisa kami periksa."
        : " Untuk melengkapi data, mohon kirim CV terbaru dalam format PDF juga ya. 🙏";
    }
    if (!email) {
      followUp += " Kami juga masih memerlukan alamat email aktif Anda sebelum lanjut ke konsultasi.";
    }
    const hasMissingRequirements = !cvReceived || !email;
    recordExchange(jid, {
      name: pushName,
      userMessage: `(mengirim file: ${docInfo.fileName} -- bukan CV, jenis: ${classification.documentType})`,
      botReply: hasMissingRequirements
        ? `${GENERIC_FILE_RECEIVED_REPLY}\n\n${followUp}`
        : GENERIC_FILE_RECEIVED_REPLY,
    });
    if (!hasMissingRequirements) {
      logger.log(`[keluar] ${jid}: (balasan generik sudah dikirim; CV dan email sudah tercatat)`);
      return;
    }
    try {
      await sock.sendMessage(jid, { text: followUp });
      logger.log(`[keluar] ${jid}: ${followUp}`);
    } catch (err) {
      logger.error(`[cv] Gagal mengirim tindak lanjut dokumen untuk ${jid}:`, err);
    }
    return;
  }

  // Hanya file yang benar-benar dikenali sebagai CV yang memenuhi syarat CV.
  markCvReceived(jid);

  const {
    history,
    isReturning,
    cvReceived,
    email,
    workingVisaAssessmentAsked,
    leadGenerated,
    uploadedDocumentTypes,
    visaCategory,
    phone,
    qualifiedAt,
    bookingPendingEmail,
    insightlyLeadId,
    initialAssessment,
  } = getContactContext(jid);
  const category = detectVisaCategoryFromHistory(history, visaCategory);

  const screening = await screenCv(cvText, category);
  setCvScreeningResult(jid, Boolean(screening.eligible));
  logger.log(
    `[cv] Hasil screening CV dari ${jid} (kategori ${category}): eligible=${screening.eligible}, confidence=${screening.confidence}. Alasan: ${screening.reasoning}`
  );

  try {
    const contact = {
      jid,
      name: pushName,
      isReturning,
      cvReceived,
      email,
      workingVisaAssessmentAsked,
      leadGenerated,
      uploadedDocumentTypes,
      visaCategory,
      phone,
      qualifiedAt,
      bookingPendingEmail,
      insightlyLeadId,
      initialAssessment,
    };
    const answerResult = await generateAnswer("(Pelanggan mengirim file CV.)", history, contact, {
      cvScreening: { ...screening, category },
    });
    let reply = typeof answerResult === "string" ? answerResult : answerResult?.text;
    if (!reply) {
      reply = "Terima kasih, CV-nya sudah kami terima. Tim kami akan mengeceknya lebih lanjut ya.";
    }
    // Jangan bergantung pada model untuk mengingat syarat email yang wajib.
    // CV tetap bisa diterima/disaring, tetapi klien perlu tahu data apa yang
    // masih kurang sebelum percakapan dapat dilanjutkan ke konsultasi.
    if (!email && !/alamat email|email aktif|email Anda/i.test(reply)) {
      reply += "\n\nBoleh kirim alamat email aktif Anda juga ya? Email dan CV diperlukan sebelum kami lanjut ke konsultasi. 🙏";
    }

    recordExchange(jid, {
      name: pushName,
      userMessage: `(mengirim file: ${docInfo.fileName})`,
      botReply: reply,
    });
    await sock.sendMessage(jid, { text: reply });
    logger.log(`[keluar] ${jid}: ${reply}`);
  } catch (err) {
    logger.error(`[bot] Gagal membalas hasil screening CV untuk ${jid}:`, err);
    try {
      await sock.sendMessage(jid, {
        text: "Terima kasih, CV-nya sudah kami terima dan simpan dengan baik 🙏 Tim kami akan cek lebih lanjut ya.",
      });
    } catch {
      // non-kritikal
    }
  }
}

async function handleSelfTestCommand(sock, msg) {
  if (!ALLOW_SELF_TEST) return false;
  const text = getExtractedText(msg.message)?.trim();
  const jid = msg.key.remoteJid;
  if (
    !/^\/test(?:\s|$)/i.test(text || "") ||
    !jid ||
    jid === "status@broadcast" ||
    jid.endsWith("@newsletter") ||
    jid.endsWith("@g.us")
  ) return false;

  const testMessage = text.replace(/^\/test\s*/i, "").trim();
  if (testMessage) {
    logger.log(`[self-test] Menjalankan alur chatbot untuk chat pribadi (${msg.key.remoteJid}).`);
    await processCombinedMessage(sock, jid, testMessage, sock.user?.name || null);
    return true;
  }

  const stats = knowledgeBaseStats();
  const kbStatus = stats.chunkCount > 0
    ? `Knowledge base aktif (${stats.pageCount} halaman, ${stats.chunkCount} bagian).`
    : "Knowledge base kosong.";
  await sock.sendMessage(msg.key.remoteJid, {
    text: `✅ Self-test berhasil. Bot menerima perintah dan bisa membalas chat ini. ${kbStatus}`,
  });
  logger.log(`[self-test] Berhasil untuk chat pribadi (${msg.key.remoteJid}).`);
  return true;
}

async function startBot() {
  logger.pruneOldLogs();
  startAutoCrawlSchedule();

  const stats = knowledgeBaseStats();
  logger.log("=== WA Chatbot — Knowledge Base ===");
  if (stats.chunkCount > 0) {
    logger.log(
      `Knowledge base aktif: ${stats.pageCount} halaman, ${stats.chunkCount} bagian teks total.`
    );
    if (stats.sourceSummaries && stats.sourceSummaries.length) {
      for (const line of stats.sourceSummaries) logger.log(`  - ${line}`);
    }
  } else {
    logger.warn(
      'PERINGATAN: knowledge base kosong. Jalankan "npm run crawl -- <url-website>" terlebih dahulu.'
    );
  }

  logger.log(
    isHeartbeatConfigured()
      ? "[heartbeat] Notifikasi bot-offline via Zapier AKTIF (HEARTBEAT_WEBHOOK_URL terisi)."
      : "[heartbeat] Notifikasi bot-offline via Zapier NONAKTIF (HEARTBEAT_WEBHOOK_URL belum diisi di .env — bot tetap jalan normal tanpa fitur ini)."
  );

  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  const { version, source: versionSource } = await resolveWaVersion();
  const browser = resolveBrowser();
  if (!loggedVersionInfo) {
    logger.log(
      `[koneksi] Versi WhatsApp Web: ${version.join(".")} (sumber: ${versionSource}); browser: ${browser.join(" / ")}; platform: ${(process.env.WA_PLATFORM || "MACOS").toUpperCase()}.`
    );
    loggedVersionInfo = true;
  }

  const sock = makeWASocket({
    version,
    auth: state,
    logger: pino({ level: "silent" }),
    printQRInTerminal: false,
    browser,
    msgRetryCounterCache,
  });

  // Recognize messages sent by this process so their WhatsApp echo is not
  // added twice. Other outgoing messages from the linked phone were written
  // manually and should be kept in the conversation context for assessment.
  const originalSendMessage = sock.sendMessage.bind(sock);
  sock.sendMessage = async (jid, content, options) => {
    const text = String(content?.text || content?.caption || "").trim();
    const signature = text ? `${jid}\u0000${text}` : null;
    const sentAt = Date.now();
    for (const [key, expiresAt] of recentBotSentText) {
      if (expiresAt < sentAt) recentBotSentText.delete(key);
    }
    if (signature) recentBotSentText.set(signature, sentAt + 60_000);
    try {
      const result = await originalSendMessage(jid, content, options);
      if (result?.key?.id) {
        botSentMessageIds.add(result.key.id);
        if (botSentMessageIds.size > 1000) {
          botSentMessageIds.delete(botSentMessageIds.values().next().value);
        }
      }
      return result;
    } catch (err) {
      if (signature) recentBotSentText.delete(signature);
      throw err;
    }
  };

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("chats.phoneNumberShare", ({ lid, jid: pnJid }) => {
    if (lid && pnJid) setContactPhone(lid, pnJid);
  });

  sock.ev.on("connection.update", (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      logger.log("\nScan QR code ini dengan WhatsApp Anda (Linked Devices > Link a Device):\n");
      qrcode.generate(qr, { small: true });
    }

    if (connection === "close") {
      stopHeartbeat();
      stopCaseClosureNotificationPolling();
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const shouldReconnect = statusCode !== DisconnectReason.loggedOut;
      consecutiveFailures += 1;
      const delayMs = Math.min(60_000, 3000 * 2 ** Math.min(consecutiveFailures - 1, 5));
      const detail = lastDisconnect?.error?.data ? ` detail=${JSON.stringify(lastDisconnect.error.data)}` : "";
      logger.log(
        `Koneksi terputus (kode ${statusCode}${detail}). ${
          shouldReconnect
            ? `Mencoba menyambung ulang dalam ${Math.round(delayMs / 1000)} detik (gagal beruntun: ${consecutiveFailures})...`
            : "Sesi logout — hapus folder auth_session lalu jalankan ulang untuk scan QR baru."
        }`
      );
      if (statusCode === 405 && consecutiveFailures === 5) {
        logger.log(
          "[koneksi] Pairing terus ditolak WhatsApp (405). Coba ganti kombinasi di .env lalu restart bot, satu per satu: " +
            "(a) WA_VERSION=2,3000,1033893291  (b) WA_BROWSER=ubuntu  (c) WA_PLATFORM=WEB. Lihat README bagian v15."
        );
      }
      if (shouldReconnect) {
        setTimeout(() => startBot().catch((err) => logger.error("[koneksi] Gagal menyambung ulang:", err)), delayMs);
      }
    } else if (connection === "open") {
      consecutiveFailures = 0;
      logger.log("✅ Terhubung ke WhatsApp. Bot siap membalas pesan otomatis.");
      startHeartbeat(logger);
      startCaseClosureNotificationPolling(sock);
    }
  });

  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    if (type !== "notify" && type !== "append") return;

    for (const msg of messages) {
      try {
        if (msg.key.fromMe) {
          if (await handleSelfTestCommand(sock, msg)) continue;
          const sentText = getExtractedText(msg.message)?.trim();
          const signature = sentText ? `${msg.key.remoteJid}\u0000${sentText}` : null;
          const knownBotMessage = msg.key.id && botSentMessageIds.delete(msg.key.id);
          const recentBotEcho = signature && (recentBotSentText.get(signature) || 0) >= Date.now();
          if (signature && recentBotEcho) recentBotSentText.delete(signature);
          const timestampMs = Number(msg.messageTimestamp) * 1000;
          const isRecentAppend =
            type === "append" &&
            Number.isFinite(timestampMs) &&
            Math.abs(Date.now() - timestampMs) <= 2 * 60 * 1000;
          if (type === "notify" || isRecentAppend) {
            await handleSentTicketClosureCommand(sock, msg);
          }
          if (sentText && !knownBotMessage && !recentBotEcho && !sentText.startsWith("/")) {
            recordAssistantMessage(msg.key.remoteJid, sentText);
            logger.log(`[keluar-manual] ${msg.key.remoteJid}: ${sentText}`);
          }
          continue;
        }
        if (type !== "notify") continue;
        await handleIncomingMessage(sock, msg);
      } catch (err) {
        logger.error("[bot] Gagal memproses pesan:", err);
      }
    }
  });
}

async function handleIncomingMessage(sock, msg) {
  const jid = msg.key.remoteJid;
  if (!jid || jid === "status@broadcast" || jid.endsWith("@newsletter")) return;
  if (msg.key.fromMe) return;
  if (!ALLOW_GROUPS && jid.endsWith("@g.us")) return;
  if (IGNORE_JIDS.includes(jid)) return;

  const realPhoneJid =
    msg.key.senderPn || msg.key.participantPn || (jid.endsWith("@s.whatsapp.net") ? jid : null);
  if (realPhoneJid) setContactPhone(jid, realPhoneJid);

  const pushName = msg.pushName?.trim() || null;

  const plainText =
    msg.message?.conversation ||
    msg.message?.extendedTextMessage?.text ||
    "";
  if (plainText.trim().startsWith("/")) {
    const handledCmd = await handleConsultantTicketCommand(sock, jid, plainText, realPhoneJid);
    if (handledCmd) return;
  }

  const docInfo = getDocumentInfo(msg.message);
  if (docInfo) {
    await handleIncomingCvDocument(sock, jid, msg, pushName, docInfo);
    return;
  }

  const text = getExtractedText(msg.message);
  if (!text || !text.trim()) return;

  logger.log(`[masuk] ${jid}${pushName ? ` (${pushName})` : ""}: ${text}`);

  try {
    await sock.presenceSubscribe(jid);
    await sock.sendPresenceUpdate("composing", jid);
  } catch {
    // presence tidak kritikal
  }

  let buf = pendingBuffers.get(jid);
  if (!buf) {
    buf = { texts: [], pushName, firstMessageAt: Date.now(), debounceTimer: null };
    pendingBuffers.set(jid, buf);
  }
  buf.texts.push(text);
  if (pushName) buf.pushName = pushName;

  scheduleFlush(sock, jid);
}

startBot().catch((err) => {
  logger.error("Bot gagal dijalankan:", err);
  process.exit(1);
});

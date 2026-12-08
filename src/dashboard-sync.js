// UPDATE 2026-12-01 (v14): kirim STATISTIK tiap kontak WhatsApp ke database
// dashboard (Supabase project "Chatbot", tabel `bot_contacts`) supaya
// dashboard di Render bisa menghitung funnel: chat masuk -> qualified ->
// lead di CRM -> sudah bayar konsultasi.
//
// Kenapa langsung ke database (bukan lewat API dashboard)? Dashboard di
// Render paket Free "tidur" kalau sepi dan butuh ~50 detik untuk bangun --
// database Supabase selalu menyala, jadi data dari bot tidak pernah hilang
// karena dashboard sedang tidur.
//
// Yang dikirim HANYA statistik (nama, email, kategori visa, jumlah pesan,
// tanggal-tanggal penting, status CV/qualified/lead). Isi percakapan TIDAK
// pernah dikirim ke dashboard.
//
// Semua proses di sini fire-and-forget: kalau DASHBOARD_DATABASE_URL kosong
// atau database sedang error, bot TETAP membalas pelanggan seperti biasa.

import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { extractPhoneFromJid } from "./insightly.js";

const DATABASE_URL = process.env.DASHBOARD_DATABASE_URL;
const DEBOUNCE_MS = 3000;

let pool = null;
let tableReady = null;
const pending = new Map(); // jid -> { timer, contact }

export function isDashboardSyncConfigured() {
  return Boolean(DATABASE_URL);
}

function getPool() {
  if (!DATABASE_URL) return null;
  if (!pool) {
    const isLocal = DATABASE_URL.includes("localhost") || DATABASE_URL.includes("127.0.0.1");
    pool = new pg.Pool({
      connectionString: DATABASE_URL,
      ssl: isLocal ? false : { rejectUnauthorized: false },
      max: 3,
      idleTimeoutMillis: 30_000,
    });
    pool.on("error", (err) => console.error("[dashboard-sync] Koneksi database error:", err.message));
  }
  return pool;
}

// Tabel juga dibuat otomatis oleh dashboard saat start. Dibuat di sini juga
// (IF NOT EXISTS) supaya sinkron tetap jalan walau dashboard belum pernah
// di-deploy ulang dengan skema terbaru.
async function ensureTable(db) {
  if (!tableReady) {
    tableReady = db
      .query(
        `CREATE TABLE IF NOT EXISTS bot_contacts (
          jid TEXT PRIMARY KEY,
          name TEXT,
          email TEXT,
          phone TEXT,
          visa_category TEXT,
          first_seen_at TIMESTAMPTZ,
          last_seen_at TIMESTAMPTZ,
          user_message_count INTEGER NOT NULL DEFAULT 0,
          cv_received_at TIMESTAMPTZ,
          cv_screening_eligible BOOLEAN,
          qualified_at TIMESTAMPTZ,
          qualified_reason TEXT,
          lead_generated_at TIMESTAMPTZ,
          insightly_lead_id BIGINT,
          uploaded_document_types TEXT[] NOT NULL DEFAULT '{}',
          conversation_mode TEXT NOT NULL DEFAULT 'BOT',
          active_ticket_id BIGINT,
          synced_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`
      )
      .then(() =>
        db.query(
          `ALTER TABLE IF EXISTS public.case_tickets
           ADD COLUMN IF NOT EXISTS case_manager_category TEXT`
        )
      )
      .catch((err) => {
        tableReady = null;
        throw err;
      });
  }
  return tableReady;
}

function userMessageCount(contact) {
  if (Number.isInteger(contact.userMessageCount)) return contact.userMessageCount;
  return (contact.messages || []).filter((m) => m.role === "user").length;
}

/** Ubah isi file kontak (memory.js) jadi baris tabel bot_contacts. */
export function contactToRow(contact) {
  const phone =
    contact.phone ||
    (/@(s\.whatsapp\.net|c\.us)$/.test(contact.jid || "") ? extractPhoneFromJid(contact.jid) : null);
  return [
    contact.jid,
    contact.name || null,
    contact.email || null,
    phone,
    contact.visaCategory || null,
    contact.firstSeenAt || null,
    contact.lastSeenAt || null,
    userMessageCount(contact),
    contact.cvReceivedAt || null,
    typeof contact.cvScreeningEligible === "boolean" ? contact.cvScreeningEligible : null,
    contact.qualifiedAt || contact.leadGeneratedAt || null,
    contact.qualifiedReason || (contact.leadGeneratedAt ? "lead-generated" : null),
    contact.leadGeneratedAt || null,
    contact.insightlyLeadId ? Number(contact.insightlyLeadId) : null,
    Array.isArray(contact.uploadedDocumentTypes) ? contact.uploadedDocumentTypes : [],
    contact.conversationMode || "BOT",
    contact.activeTicketId ? Number(contact.activeTicketId) : null,
  ];
}

const UPSERT_SQL = `
  INSERT INTO bot_contacts (
    jid, name, email, phone, visa_category, first_seen_at, last_seen_at,
    user_message_count, cv_received_at, cv_screening_eligible, qualified_at,
    qualified_reason, lead_generated_at, insightly_lead_id, uploaded_document_types,
    conversation_mode, active_ticket_id, synced_at
  ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17, now())
  ON CONFLICT (jid) DO UPDATE SET
    name = EXCLUDED.name,
    email = EXCLUDED.email,
    phone = COALESCE(EXCLUDED.phone, bot_contacts.phone),
    visa_category = EXCLUDED.visa_category,
    first_seen_at = EXCLUDED.first_seen_at,
    last_seen_at = EXCLUDED.last_seen_at,
    user_message_count = EXCLUDED.user_message_count,
    cv_received_at = EXCLUDED.cv_received_at,
    cv_screening_eligible = EXCLUDED.cv_screening_eligible,
    qualified_at = EXCLUDED.qualified_at,
    qualified_reason = EXCLUDED.qualified_reason,
    lead_generated_at = EXCLUDED.lead_generated_at,
    insightly_lead_id = COALESCE(EXCLUDED.insightly_lead_id, bot_contacts.insightly_lead_id),
    uploaded_document_types = EXCLUDED.uploaded_document_types,
    conversation_mode = COALESCE(bot_contacts.conversation_mode, EXCLUDED.conversation_mode),
    active_ticket_id = CASE
      WHEN bot_contacts.conversation_mode = 'BOT' THEN NULL
      ELSE COALESCE(bot_contacts.active_ticket_id, EXCLUDED.active_ticket_id)
    END,
    synced_at = now()`;

export async function upsertContactNow(contact) {
  const db = getPool();
  if (!db || !contact?.jid) return false;
  await ensureTable(db);
  await db.query(UPSERT_SQL, contactToRow(contact));
  return true;
}

/**
 * Dipanggil memory.js setiap kali file kontak disimpan. Ditunda 3 detik
 * (debounce) per kontak supaya satu putaran chat yang menyimpan file
 * beberapa kali cuma menghasilkan satu kali tulis ke database.
 */
export function queueContactSync(contact) {
  if (!DATABASE_URL || !contact?.jid) return;
  const existing = pending.get(contact.jid);
  if (existing) clearTimeout(existing.timer);
  const snapshot = JSON.parse(
    JSON.stringify({ ...contact, messages: undefined, userMessageCount: userMessageCount(contact) })
  );
  const timer = setTimeout(() => {
    pending.delete(contact.jid);
    upsertContactNow(snapshot).catch((err) =>
      console.error(`[dashboard-sync] Gagal sinkron kontak ${contact.jid}:`, err.message)
    );
  }, DEBOUNCE_MS);
  timer.unref?.();
  pending.set(contact.jid, { timer, snapshot });
}

/** Kirim SEMUA kontak yang ada di data/conversations (dipakai skrip backfill). */
export async function syncAllContacts(conversationsDir, enrich = (c) => c) {
  const files = fs.readdirSync(conversationsDir).filter((f) => f.endsWith(".json"));
  let ok = 0;
  let failed = 0;
  for (const file of files) {
    try {
      const contact = JSON.parse(fs.readFileSync(path.join(conversationsDir, file), "utf-8"));
      if (!contact.jid) continue;
      await upsertContactNow(enrich(contact));
      ok++;
    } catch (err) {
      failed++;
      console.error(`[dashboard-sync] Gagal sinkron ${file}:`, err.message);
    }
  }
  return { total: files.length, ok, failed };
}

export async function closeDashboardSync() {
  if (pool) await pool.end();
}

// ===========================================================================
// Tiket Eskalasi Kasus Kompleks (`public.case_tickets` & `public.bot_contacts`)
// ===========================================================================

const DEFAULT_CONSULTANT = {
  id: "dinda-widasuari",
  name: "Dinda Widasuari",
  jid: "6282247436202@s.whatsapp.net",
};

const WORKING_VISA_CONSULTANT = {
  id: "fredy-setiawan",
  name: "Fredy Setiawan",
  jid: "6281238456835@s.whatsapp.net",
};

const CASE_MANAGER_CATEGORY_BY_VISA = {
  "partner-family": "family_visa",
  "visitor-tourist": "family_visa",
  citizenship: "family_visa",
  "humanitarian-protection": "family_visa",
  "bridging-visa": "family_visa",
  "family-immigration-matters": "family_visa",
  "refusal-cancellation-overstay": "family_visa",
  "tribunal-ministerial": "family_visa",
  "working-holiday": "working_visa",
  "skilled-migration": "working_visa",
  "employer-sponsored": "working_visa",
  "temporary-work": "working_visa",
  "temporary-graduate": "working_visa",
  "working-visa-general": "working_visa",
};

export function resolveCaseManagerCategory(visaCategory) {
  return Object.prototype.hasOwnProperty.call(CASE_MANAGER_CATEGORY_BY_VISA, visaCategory)
    ? CASE_MANAGER_CATEGORY_BY_VISA[visaCategory]
    : null;
}

let closureNotificationsTableReady = null;

async function ensureClosureNotificationsTable(db) {
  if (!closureNotificationsTableReady) {
    closureNotificationsTableReady = db
      .query(
        `CREATE TABLE IF NOT EXISTS public.case_ticket_closure_notifications (
          id BIGSERIAL PRIMARY KEY,
          ticket_id BIGINT NOT NULL,
          ticket_code TEXT NOT NULL,
          contact_jid TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          sent_at TIMESTAMPTZ,
          cancelled_at TIMESTAMPTZ
        )`
      )
      .then(() =>
        db.query(
          `CREATE INDEX IF NOT EXISTS idx_case_ticket_closure_notifications_pending
           ON public.case_ticket_closure_notifications (id)
           WHERE sent_at IS NULL AND cancelled_at IS NULL`
        )
      )
      .catch((err) => {
        closureNotificationsTableReady = null;
        throw err;
      });
  }
  return closureNotificationsTableReady;
}

export function resolveConsultantForCase({ visaCategory = null, caseManagerCategory } = {}) {
  const category = caseManagerCategory === undefined
    ? resolveCaseManagerCategory(visaCategory)
    : caseManagerCategory;
  if (category === "family_visa") return DEFAULT_CONSULTANT;
  if (category === "working_visa") return WORKING_VISA_CONSULTANT;
  return null;
}

/**
 * Ambil tiket aktif (status OPEN atau ASSIGNED) beserta mode percakapan
 * kontak berdasarkan `contactJid`. Mengembalikan null jika DB belum dikonfigurasi
 * atau tidak ada tiket aktif.
 */
export async function getActiveTicketForJid(contactJid) {
  const db = getPool();
  if (!db || !contactJid) return null;
  try {
    await ensureTable(db);
    const { rows } = await db.query(
      `SELECT
         c.jid,
         c.conversation_mode,
         c.active_ticket_id,
         t.id,
         t.ticket_code,
         t.contact_jid,
         c.phone AS contact_phone,
         t.visa_category,
         t.case_manager_category,
         t.status,
         t.assigned_consultant_id,
         t.assigned_consultant_name,
         t.assigned_consultant_jid,
         t.complexity_reason,
         t.case_summary,
         t.opened_at,
         t.assigned_at
       FROM public.bot_contacts c
       LEFT JOIN public.case_tickets t
         ON t.id = c.active_ticket_id
        AND t.status IN ('OPEN', 'ASSIGNED')
       WHERE c.jid = $1
       LIMIT 1`,
      [contactJid]
    );

    if (rows[0]?.id) {
      return rows[0];
    }

    const fallback = await db.query(
      `SELECT
         id, ticket_code, contact_jid, visa_category, case_manager_category, status,
         assigned_consultant_id, assigned_consultant_name, assigned_consultant_jid,
         complexity_reason, case_summary, opened_at, assigned_at
       FROM public.case_tickets
       WHERE contact_jid = $1
         AND status IN ('OPEN', 'ASSIGNED')
       ORDER BY id DESC
       LIMIT 1`,
      [contactJid]
    );
    return fallback.rows[0] || null;
  } catch (err) {
    console.error(`[dashboard-sync] Gagal cek tiket aktif untuk ${contactJid}:`, err.message);
    return null;
  }
}

export async function getActiveTicketsByConsultantJid(consultantJid) {
  const db = getPool();
  if (!db || !consultantJid) return [];

  try {
    await ensureTable(db);
    const { rows } = await db.query(
      `SELECT
         t.id,
         t.ticket_code,
         t.contact_jid,
         c.phone AS contact_phone,
         t.visa_category,
         t.case_manager_category,
         t.status,
         t.assigned_consultant_id,
         t.assigned_consultant_name,
         t.assigned_consultant_jid,
         t.assigned_at,
         t.complexity_reason,
         t.case_summary,
         t.opened_at
       FROM public.case_tickets t
       LEFT JOIN public.bot_contacts c
         ON c.jid = t.contact_jid
       WHERE t.assigned_consultant_jid = $1
         AND t.status IN ('OPEN', 'ASSIGNED')
       ORDER BY t.opened_at DESC`,
      [consultantJid]
    );
    return rows;
  } catch (err) {
    console.error(`[dashboard-sync] Gagal mengambil tiket aktif case manager ${consultantJid}:`, err.message);
    return [];
  }
}

export async function getPendingTicketClosureNotifications(limit = 10) {
  const db = getPool();
  if (!db) return [];
  await ensureClosureNotificationsTable(db);
  const { rows } = await db.query(
    `SELECT id, ticket_id, ticket_code, contact_jid
     FROM public.case_ticket_closure_notifications
     WHERE sent_at IS NULL
       AND cancelled_at IS NULL
     ORDER BY id ASC
     LIMIT $1`,
    [limit]
  );
  return rows;
}

export async function markTicketClosureNotificationSent(notificationId) {
  const db = getPool();
  if (!db) return false;
  await ensureClosureNotificationsTable(db);
  const result = await db.query(
    `UPDATE public.case_ticket_closure_notifications
     SET sent_at = now()
     WHERE id = $1
       AND sent_at IS NULL
       AND cancelled_at IS NULL`,
    [notificationId]
  );
  return result.rowCount > 0;
}

export async function createCaseTicketForJid({
  contactJid,
  contactName = null,
  insightlyLeadId = null,
  visaCategory = null,
  caseManagerCategory,
  complexityReason = "COMPLEX_CASE",
  caseSummary = "",
}) {
  const db = getPool();
  if (!db || !contactJid) return null;

  await ensureTable(db);

  // Cegah pembuatan tiket ganda jika sudah ada tiket aktif
  const existing = await getActiveTicketForJid(contactJid);
  if (existing && (existing.status === "OPEN" || existing.status === "ASSIGNED")) {
    return existing;
  }

  const resolvedCaseManagerCategory = caseManagerCategory === undefined
    ? resolveCaseManagerCategory(visaCategory)
    : caseManagerCategory;
  const consultant = resolveConsultantForCase({
    visaCategory,
    caseManagerCategory: resolvedCaseManagerCategory,
  });
  const hasConsultant = Boolean(consultant?.jid || consultant?.id);
  const initialStatus = "OPEN";
  const initialMode = hasConsultant ? "ASSIGNED_CONSULTANT" : "TICKET_OPEN";

  const ticketCode = `TKT-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;

  await db.query("BEGIN");
  try {
    await db.query(
      `INSERT INTO public.bot_contacts (jid, name, visa_category, first_seen_at, last_seen_at, conversation_mode)
       VALUES ($1, $2, $3, now(), now(), $4)
       ON CONFLICT (jid) DO UPDATE SET
         name = COALESCE(EXCLUDED.name, bot_contacts.name),
         visa_category = COALESCE(EXCLUDED.visa_category, bot_contacts.visa_category),
         last_seen_at = now()`,
      [contactJid, contactName, visaCategory, initialMode]
    );

    const { rows } = await db.query(
      `INSERT INTO public.case_tickets (
         ticket_code,
         contact_jid,
         insightly_lead_id,
         visa_category,
         case_manager_category,
         status,
         assigned_consultant_id,
         assigned_consultant_name,
         assigned_consultant_jid,
         assigned_at,
         complexity_reason,
         case_summary,
         opened_at,
         updated_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, CASE WHEN $9::text IS NOT NULL THEN now() ELSE NULL END, $10, $11, now(), now())
       RETURNING id, ticket_code, contact_jid, visa_category, case_manager_category, status, assigned_consultant_id, assigned_consultant_name, assigned_consultant_jid, case_summary, assigned_at, opened_at`,
      [
        ticketCode,
        contactJid,
        insightlyLeadId,
        visaCategory,
        resolvedCaseManagerCategory,
        initialStatus,
        consultant?.id || null,
        consultant?.name || null,
        consultant?.jid || null,
        complexityReason,
        caseSummary,
      ]
    );

    const createdTicket = rows[0];

    await db.query(
      `UPDATE public.bot_contacts
       SET conversation_mode = $2,
           active_ticket_id = $3,
           synced_at = now()
       WHERE jid = $1`,
      [contactJid, initialMode, createdTicket.id]
    );

    await db.query("COMMIT");
    return createdTicket;
  } catch (err) {
    await db.query("ROLLBACK");
    console.error(`[dashboard-sync] Gagal membuat tiket untuk ${contactJid}:`, err.message);
    throw err;
  }
}

export async function closeCaseTicketByTicketId(
  ticketId,
  resolutionNote = "Closed by case manager",
  closedBy = "case_manager"
) {
  const db = getPool();
  if (!db || !ticketId) return null;

  await ensureTable(db);
  await ensureClosureNotificationsTable(db);

  await db.query("BEGIN");
  try {
    const { rows } = await db.query(
      `UPDATE public.case_tickets
       SET status = 'CLOSED',
           closed_at = now(),
           closed_by = COALESCE(closed_by, $3),
           updated_at = now(),
           resolution_note = COALESCE(resolution_note, $2)
       WHERE id = $1
         AND status IN ('OPEN', 'ASSIGNED')
       RETURNING id, ticket_code, contact_jid, status, assigned_consultant_jid, closed_at, closed_by`,
      [ticketId, resolutionNote, closedBy]
    );

    if (rows[0]) {
      await db.query(
        `INSERT INTO public.case_ticket_closure_notifications (ticket_id, ticket_code, contact_jid)
         VALUES ($1, $2, $3)`,
        [rows[0].id, rows[0].ticket_code, rows[0].contact_jid]
      );

      await db.query(
        `UPDATE public.bot_contacts
         SET conversation_mode = 'BOT',
             active_ticket_id = NULL,
             synced_at = now()
         WHERE jid = $1
           AND (active_ticket_id = $2 OR active_ticket_id IS NULL)`,
        [rows[0].contact_jid, rows[0].id]
      );
    }

    await db.query("COMMIT");
    return rows[0] || null;
  } catch (err) {
    await db.query("ROLLBACK");
    console.error(`[dashboard-sync] Gagal menutup tiket ${ticketId}:`, err.message);
    throw err;
  }
}

export async function closeCaseTicketByJid(
  contactJid,
  resolutionNote = "Closed by case manager",
  closedBy = "case_manager"
) {
  const activeTicket = await getActiveTicketForJid(contactJid);
  if (!activeTicket) return null;
  return closeCaseTicketByTicketId(activeTicket.id, resolutionNote, closedBy);
}

import { createHash } from "node:crypto";
import { upsertInsightlyAssessmentNote } from "./insightly.js";
import { getContactContext, updateInitialAssessment } from "./memory.js";
import { buildAssessmentPayload, getMissingAssessmentFields } from "./initial-assessment.js";

const DASHBOARD_URL = process.env.ASSESSMENT_DASHBOARD_URL || "";
const DASHBOARD_TOKEN = process.env.ASSESSMENT_DASHBOARD_TOKEN || "";

function payloadHash(payload) {
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

async function sendAssessmentToDashboard(payload) {
  if (!DASHBOARD_URL) {
    console.warn("[assessment] Dashboard endpoint belum dikonfigurasi; JSON assessment belum dikirim.");
    return false;
  }
  if (!DASHBOARD_TOKEN) {
    console.error("[assessment] ASSESSMENT_DASHBOARD_TOKEN belum dikonfigurasi; JSON assessment tidak dikirim.");
    return false;
  }

  let endpoint;
  try {
    endpoint = new URL(DASHBOARD_URL);
  } catch {
    console.error("[assessment] ASSESSMENT_DASHBOARD_URL bukan URL yang valid.");
    return false;
  }
  if (endpoint.protocol !== "https:") {
    console.error("[assessment] Endpoint assessment wajib menggunakan HTTPS.");
    return false;
  }

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${DASHBOARD_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      console.error(`[assessment] Dashboard menolak payload (HTTP ${response.status}); tidak ada isi data yang dicatat ke log.`);
      return false;
    }
    return true;
  } catch (error) {
    console.error("[assessment] Gagal mengirim JSON assessment ke dashboard:", error.message);
    return false;
  }
}

export async function syncCompleteInitialAssessment({ jid, leadId, assessment }) {
  const missingFields = getMissingAssessmentFields(
    assessment?.answers,
    assessment?.category,
    assessment?.visaSubcategory,
  );
  if (!leadId || !assessment?.category || missingFields.length) {
    return { complete: false, missingFields };
  }
  if (!assessment.collectedAt) {
    const collectedAt = new Date().toISOString();
    assessment = updateInitialAssessment(jid, {
      collectedAt,
    }) || { ...assessment, collectedAt };
  }

  const payload = buildAssessmentPayload({
    leadId,
    category: assessment.category,
    visaSubcategory: assessment.visaSubcategory,
    answers: assessment.answers,
    supportingDocuments: {
      receivedDocumentTypes: getContactContext(jid)?.uploadedDocumentTypes || [],
    },
    collectedAt: assessment.collectedAt,
  });
  const hash = payloadHash(payload);
  let noteId = assessment.insightlyNoteId || null;
  let noteSaved = Boolean(noteId && assessment.insightlyHash === hash);

  if (!noteSaved) {
    noteId = await upsertInsightlyAssessmentNote({
      leadId,
      noteId,
      title: `Initial Assessment - ${assessment.category}${assessment.visaSubcategory ? ` - ${assessment.visaSubcategory}` : ""}`,
      body: JSON.stringify(payload, null, 2),
    });
    if (noteId) {
      noteSaved = true;
      assessment = updateInitialAssessment(jid, {
        insightlyNoteId: noteId,
        insightlyHash: hash,
      }) || assessment;
    }
  }

  if (assessment.dashboardHash !== hash) {
    const dashboardSent = await sendAssessmentToDashboard(payload);
    if (dashboardSent) {
      updateInitialAssessment(jid, { dashboardHash: hash });
    }
    return { complete: true, noteSaved, dashboardSent };
  }

  return { complete: true, noteSaved, dashboardSent: true };
}

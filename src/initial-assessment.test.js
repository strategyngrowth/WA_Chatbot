import assert from "node:assert/strict";
import test from "node:test";
import {
  INITIAL_ASSESSMENT_FIELDS,
  assessmentCategoryForVisa,
  buildAssessmentPayload,
  buildAssessmentExtractionTool,
  createAssessmentAnswers,
  detectFamilyVisaSubtype,
  getMissingAssessmentFields,
  getNextAssessmentQuestion,
  getFamilySupportingDocuments,
  mergeAssessmentExtraction,
} from "./initial-assessment.js";

function completeAnswers() {
  return {
    full_name: "Alya Putri",
    date_of_birth_or_age: "32 tahun",
    current_location: "Indonesia (offshore), Jakarta",
    nationality_citizenship: "Indonesia",
    marital_status: "single",
    children: "N/A, tidak memiliki anak",
    previous_relationship: "N/A, tidak pernah menikah atau de facto",
    health_issue: "Tidak",
    character_issue: "Tidak",
    family_whereabouts: "Orang tua tinggal di Indonesia",
    relatives_partners_in_australia: "N/A, tidak memiliki keluarga atau pasangan di Australia",
    australian_visa: "N/A, belum pernah ke Australia",
    arrival_date: "N/A, belum pernah tiba di Australia",
    breach_of_visa_conditions: "Tidak",
    visa_refusal: "Tidak",
    visa_cancellation: "Tidak",
    overstay: "Tidak",
    immigration_travel_history: "N/A, belum pernah bepergian ke luar negeri",
    current_occupation: "Akuntan",
    occupation_preference: "Akuntan",
    english_test: "Tidak",
    english_test_type: "N/A, belum pernah mengikuti tes",
    english_test_date: "N/A, belum pernah mengikuti tes",
    previous_australian_company_sponsorship: "Tidak",
    skills_assessment: "Tidak",
    education_history: "Sarjana Akuntansi, lulus 2018",
    work_experience: "Akuntan selama 6 tahun",
  };
}

test("maps only the requested visa categories", () => {
  assert.equal(assessmentCategoryForVisa("partner-family"), "family_visa");
  assert.equal(assessmentCategoryForVisa("family-immigration-matters"), "family_visa");
  assert.equal(assessmentCategoryForVisa("visitor-tourist"), "family_visa");
  assert.equal(assessmentCategoryForVisa("skilled-migration"), "gsm_working_visa");
  assert.equal(assessmentCategoryForVisa("employer-sponsored"), "gsm_working_visa");
  assert.equal(assessmentCategoryForVisa("student"), null);
});

test("detects only the supported family visa subcategories and asks when unclear", () => {
  assert.equal(detectFamilyVisaSubtype("Visitor Visa subclass 600"), "visitor_600");
  assert.equal(detectFamilyVisaSubtype("Partner visa 820/801"), "partner_visa");
  assert.equal(detectFamilyVisaSubtype("Child Visa subclass 101"), "child_101");
  assert.equal(detectFamilyVisaSubtype("family visa"), null);
  assert.deepEqual(getNextAssessmentQuestion({}, "id", "family_visa"), {
    field: "visa_subcategory",
    question: "Jenis visa yang Anda tanyakan yang mana: Visitor Visa subclass 600, Partner Visa (820/801 atau 309/100), atau Child Visa subclass 101?",
  });
  assert.deepEqual(getMissingAssessmentFields({}, "family_visa"), ["visa_subcategory"]);
});

test("assessment remains incomplete when a required answer or yes-detail is missing", () => {
  const answers = createAssessmentAnswers(completeAnswers());
  answers.full_name = "N/A";
  answers.health_issue = "Ya";
  answers.current_location = "Jakarta, Indonesia";
  answers.children = "2 anak";

  assert.deepEqual(getMissingAssessmentFields(answers), [
    "full_name",
    "current_location",
    "children",
    "health_issue",
  ]);
});

test("GSM payload retains the generic dashboard shape", () => {
  const answers = completeAnswers();
  const payload = buildAssessmentPayload({
    leadId: 12345,
    category: "gsm_working_visa",
    answers,
    collectedAt: "2026-12-17T00:00:00.000Z",
  });

  assert.deepEqual(Object.keys(payload), [
    "lead_id",
    "category",
    "stage",
    "assessment_answers",
    "missing_fields",
    "collected_at",
  ]);
  assert.equal(payload.lead_id, "12345");
  assert.equal(payload.stage, "pre_consultation");
  assert.deepEqual(Object.keys(payload.assessment_answers), INITIAL_ASSESSMENT_FIELDS);
  assert.deepEqual(payload.missing_fields, []);
  assert.deepEqual(JSON.parse(JSON.stringify(payload)), payload);
});

test("family payload includes subtype fields and tracks documents separately", () => {
  const tool = buildAssessmentExtractionTool("family_visa", "visitor_600");
  const fields = Object.keys(tool.input_schema.properties.answers.properties);
  const answers = Object.fromEntries(fields.map((field) => [field, "Informasi tersedia"]));
  Object.assign(answers, {
    applicant_previous_australia_visit: "Tidak",
    applicant_criminal_history: "Tidak",
    applicant_health_history: "Tidak",
    applicant_immigration_history: "Tidak",
    applicant_relatives_friends_in_australia: "Tidak",
    applicant_self_funding_capacity: "Tidak",
    applicant_children: "Tidak",
    sponsor_in_australia: "Tidak",
  });
  const payload = buildAssessmentPayload({
    leadId: "L-123",
    category: "family_visa",
    visaSubcategory: "visitor_600",
    answers,
    supportingDocuments: { receivedDocumentTypes: ["passport"] },
  });

  assert.equal(payload.visa_subcategory, "visitor_600");
  assert.deepEqual(payload.missing_fields, []);
  assert.equal(payload.assessment_answers.applicant_australian_visa, "N/A (belum pernah mengunjungi Australia)");
  assert.equal(payload.assessment_answers.sponsor_full_name, "N/A (tidak ada sponsor di Australia)");
  assert.deepEqual(payload.supporting_documents.received_document_types, ["passport"]);
  assert.ok(payload.supporting_documents.requested.length > 0);
});

test("family yes answers need required details and conditional fields reopen after corrections", () => {
  const first = mergeAssessmentExtraction(
    {},
    { sponsor_in_australia: { value: "Tidak", evidence: ["No sponsor"] } },
    ["No sponsor"],
    "family_visa",
    "visitor_600",
  );
  assert.equal(first.answers.sponsor_full_name, "N/A (tidak ada sponsor di Australia)");

  const corrected = mergeAssessmentExtraction(
    first.answers,
    { sponsor_in_australia: { value: "Ya", evidence: ["Yes, a sponsor"] } },
    ["Yes, a sponsor"],
    "family_visa",
    "visitor_600",
  );
  assert.equal(corrected.answers.sponsor_full_name, null);
  assert.ok(getMissingAssessmentFields(corrected.answers, "family_visa", "visitor_600").includes("sponsor_full_name"));

  const unansweredDetails = mergeAssessmentExtraction(
    {},
    { applicant_criminal_history: { value: "Ya", evidence: ["Yes"] } },
    ["Yes"],
    "family_visa",
    "partner_visa",
  );
  assert.ok(getMissingAssessmentFields(unansweredDetails.answers, "family_visa", "partner_visa").includes("applicant_criminal_history"));
});

test("family student fields are non-blocking only after an explicit no", () => {
  const extraction = {
    child_full_time_student: { value: "Tidak", evidence: ["No"] },
  };
  const result = mergeAssessmentExtraction({}, extraction, ["No"], "family_visa", "child_101");
  assert.equal(result.answers.child_study_details, "N/A (bukan siswa/mahasiswa full-time)");
  assert.equal(result.answers.child_study_start, "N/A (bukan siswa/mahasiswa full-time)");
  assert.ok(!getMissingAssessmentFields(result.answers, "family_visa", "child_101").includes("child_study_details"));
  assert.ok(getFamilySupportingDocuments("child_101").length > 0);
});

test("only evidence quoted from client messages can update stored answers", () => {
  const result = mergeAssessmentExtraction(
    { full_name: "Nama lama", date_of_birth_or_age: null },
    {
      full_name: { value: "Nama baru", evidence: ["Nama saya Nama baru"] },
      date_of_birth_or_age: { value: "32 tahun", evidence: ["saya berusia 32 tahun"] },
    },
    ["Nama saya Nama baru"],
  );

  assert.equal(result.answers.full_name, "Nama baru");
  assert.equal(result.answers.date_of_birth_or_age, null);
  assert.equal(result.changed, true);
});

test("records an explicit no English test answer as N/A for dependent fields", () => {
  const result = mergeAssessmentExtraction(
    {},
    { english_test: { value: "Tidak", evidence: ["No"] } },
    ["No"],
  );

  assert.equal(result.answers.english_test, "Tidak");
  assert.equal(result.answers.english_test_type, "N/A (belum mengikuti tes)");
  assert.equal(result.answers.english_test_date, "N/A (belum mengikuti tes)");
});

test("asks only the first missing assessment question", () => {
  const next = getNextAssessmentQuestion({}, "id");
  assert.equal(next.field, "full_name");
  assert.match(next.question, /nama lengkap/i);
});

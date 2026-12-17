import assert from "node:assert/strict";
import test from "node:test";

process.env.INSIGHTLY_API_KEY = "test-api-key";
process.env.INSIGHTLY_POD = "test-pod";
const { upsertInsightlyAssessmentNote } = await import("./insightly.js");

test("creates one Insightly Note linked to the Lead and returns its Note ID", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    return {
      ok: true,
      status: 201,
      json: async () => ({ NOTE_ID: 812 }),
    };
  };

  try {
    const noteId = await upsertInsightlyAssessmentNote({
      leadId: "123",
      title: "Initial Assessment - family_visa",
      body: '{"lead_id":"123","assessment_answers":{}}',
    });

    assert.equal(noteId, 812);
    assert.equal(calls.length, 1);
    assert.match(calls[0].url, /\/v3\.1\/Notes$/);
    assert.equal(calls[0].options.method, "POST");
    const payload = JSON.parse(calls[0].options.body);
    assert.equal(payload.LINK_SUBJECT_ID, 123);
    assert.equal(payload.LINK_SUBJECT_TYPE, "Lead");
    assert.equal(payload.TITLE, "Initial Assessment - family_visa");
    assert.equal(payload.BODY, '{"lead_id":"123","assessment_answers":{}}');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("updates the existing Insightly Note instead of creating a duplicate", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    return {
      ok: true,
      status: 204,
      json: async () => {
        throw new Error("No response body");
      },
    };
  };

  try {
    const noteId = await upsertInsightlyAssessmentNote({
      leadId: "123",
      noteId: 812,
      title: "Initial Assessment - family_visa",
      body: '{"assessment_answers":{"full_name":"Updated"}}',
    });

    assert.equal(noteId, 812);
    assert.equal(calls.length, 1);
    assert.match(calls[0].url, /\/v3\.1\/Notes\/812$/);
    assert.equal(calls[0].options.method, "PUT");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

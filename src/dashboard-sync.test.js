import assert from "node:assert/strict";
import test from "node:test";
import {
  resolveCaseManagerCategory,
  resolveConsultantForCase,
} from "./dashboard-sync.js";

test("routes Family Migration services and cases to the Family Visa team", () => {
  assert.equal(resolveCaseManagerCategory("partner-family"), "family_visa");
  assert.equal(resolveCaseManagerCategory("visitor-tourist"), "family_visa");
  assert.equal(resolveCaseManagerCategory("citizenship"), "family_visa");
  assert.equal(resolveCaseManagerCategory("humanitarian-protection"), "family_visa");
  assert.equal(resolveCaseManagerCategory("bridging-visa"), "family_visa");
  assert.equal(resolveCaseManagerCategory("family-immigration-matters"), "family_visa");
  assert.equal(resolveCaseManagerCategory("refusal-cancellation-overstay"), "family_visa");
  assert.equal(resolveCaseManagerCategory("tribunal-ministerial"), "family_visa");
});

test("routes Working Visa services, including GSM, to the Working Visa team", () => {
  assert.equal(resolveCaseManagerCategory("working-holiday"), "working_visa");
  assert.equal(resolveCaseManagerCategory("skilled-migration"), "working_visa");
  assert.equal(resolveCaseManagerCategory("employer-sponsored"), "working_visa");
  assert.equal(resolveCaseManagerCategory("temporary-work"), "working_visa");
  assert.equal(resolveCaseManagerCategory("temporary-graduate"), "working_visa");
  assert.equal(resolveCaseManagerCategory("working-visa-general"), "working_visa");
});

test("leaves unrelated categories and unknown values unrouted", () => {
  assert.equal(resolveCaseManagerCategory("business-talent"), null);
  assert.equal(resolveCaseManagerCategory("student"), null);
  assert.equal(resolveCaseManagerCategory("toString"), null);
});

test("routes each category to its corresponding case manager", () => {
  assert.equal(
    resolveConsultantForCase({ caseManagerCategory: "family_visa" }).jid,
    "6282247436202@s.whatsapp.net"
  );
  assert.equal(
    resolveConsultantForCase({ caseManagerCategory: "working_visa" }).jid,
    "6281238456835@s.whatsapp.net"
  );
  assert.equal(resolveConsultantForCase({ caseManagerCategory: null }), null);
});

import assert from "node:assert/strict";
import test from "node:test";

if (!process.env.ANTHROPIC_API_KEY) process.env.ANTHROPIC_API_KEY = "test-key";
const { detectVisaCategory } = await import("./answer.js");

test("detects Family Migration products and additional services", () => {
  const examples = [
    ["Partner visa subclass 309", "partner-family"],
    ["Contributory Aged Parent subclass 884", "partner-family"],
    ["Resident Return Visa subclass 155", "partner-family"],
    ["Visitor Visa subclass 600", "visitor-tourist"],
    ["Medical Treatment Visa subclass 602", "visitor-tourist"],
    ["Australian citizenship by descent", "citizenship"],
    ["Protection Visa subclass 866", "humanitarian-protection"],
    ["Bridging Visa C subclass 030 work rights", "bridging-visa"],
    ["Health waiver matter", "family-immigration-matters"],
  ];

  for (const [message, expected] of examples) {
    assert.equal(detectVisaCategory(message), expected, message);
  }
});

test("classifies GSM as Working Visa and avoids matching short keywords inside words", () => {
  assert.equal(detectVisaCategory("General Skilled Migration subclass 189"), "skilled-migration");
  assert.equal(detectVisaCategory("Subclass 191 regional permanent visa pathway"), "skilled-migration");
  assert.equal(detectVisaCategory("Employer sponsored subclass 482"), "employer-sponsored");
  assert.equal(detectVisaCategory("DAMA Labour Agreement stream subclass 482"), "employer-sponsored");
  assert.equal(detectVisaCategory("Training Visa subclass 407"), "temporary-work");
  assert.equal(detectVisaCategory("Temporary Work subclass 400"), "temporary-work");
  assert.equal(detectVisaCategory("Temporary Activity Visa subclass 408"), "temporary-work");
  assert.equal(detectVisaCategory("Temporary Graduate Visa subclass 485"), "temporary-graduate");
  assert.equal(detectVisaCategory("Work and Holiday subclass 462"), "working-holiday");
  assert.equal(detectVisaCategory("Australian citizenship by descent"), "citizenship");
  assert.equal(detectVisaCategory("I need to start planning my application"), null);
});

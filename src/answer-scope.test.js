import assert from "node:assert/strict";
import test from "node:test";

process.env.ANTHROPIC_API_KEY = "test-api-key";
const { isOutOfScopeRequest, normalizeMessageForUnderstanding } = await import("./answer.js");

const holidayVisaHistory = [
  { role: "user", content: "Halo saya Fredy saya mau konsul untuk visa holiday" },
  {
    role: "assistant",
    content:
      "Jadi kamu tertarik untuk mengajukan visa liburan ke Australia ya? Berapa lama kamu berencana tinggal? Kapan kira-kira kamu berangkat? Ada yang mau dikunjungi?",
  },
];

test("keeps a long answer to the bot's visa follow-up in scope", () => {
  const answer =
    "Rencana saya mau liburan di au selama 4 bulan dan ingin berangkan di bulan juli 2027, saya liburannya ke perth";

  assert.ok(answer.length > 100);
  assert.equal(isOutOfScopeRequest(answer, holidayVisaHistory), false);
});

test("keeps explicit out-of-scope requests rejected during a visa conversation", () => {
  assert.equal(
    isOutOfScopeRequest("Tolong booking hotel di Perth untuk saya", holidayVisaHistory),
    true,
  );
});

test("does not treat a question without prior visa context as an in-scope follow-up", () => {
  assert.equal(
    isOutOfScopeRequest("Bagaimana cuaca di Perth sekarang?", [
      { role: "assistant", content: "Boleh ceritakan rencana perjalanan Anda?" },
    ]),
    true,
  );
});

test("understands AU as Australia in a visa or travel conversation", () => {
  const history = [{ role: "user", content: "Saya mau tanya visa holiday Australia" }];
  const message = normalizeMessageForUnderstanding("Saya mau liburan di AU", history);

  assert.equal(message, "Saya mau liburan di Australia");
  assert.equal(isOutOfScopeRequest("Saya mau liburan di AU", []), false);
});

test("expands common Indonesian chat shorthand for understanding without changing the original", () => {
  assert.equal(
    normalizeMessageForUnderstanding("sy mau liburan 4 bln di au, brp lama prosesnya?"),
    "saya mau liburan 4 bulan di Australia, berapa lama prosesnya?",
  );
});

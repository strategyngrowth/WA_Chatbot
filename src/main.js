// UPDATE 2026-12-01 (v15): titik masuk bot (npm start & pm2). Menjalankan
// tambalan Baileys (scripts/patch-baileys.mjs) DULU, baru memuat bot.js --
// urutan ini penting karena tambalan harus sudah ada di file Baileys
// SEBELUM Baileys dimuat ke memori.
import { patchBaileys } from "../scripts/patch-baileys.mjs";

patchBaileys({ quiet: true });
await import("./bot.js");

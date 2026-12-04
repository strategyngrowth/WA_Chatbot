// Retrieval sederhana berbasis kata kunci (tanpa perlu API embedding tambahan).
// Untuk knowledge base berukuran kecil-menengah (ratusan halaman) ini cukup
// akurat dan gratis. Setiap kali dipanggil, file knowledge_base.json dibaca
// ulang jika berubah, jadi menjalankan `npm run crawl` sambil bot aktif akan
// langsung ter-update tanpa perlu restart bot.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const KB_PATH = path.join(__dirname, "..", "data", "knowledge_base.json");

const STOPWORDS = new Set(
  `yang di ke dari dan atau untuk pada dengan ini itu adalah akan bisa apa
   apakah saya anda kamu kami kita nya juga tidak ada karena jika kalau
   bagaimana berapa dimana kapan siapa mengapa kenapa dong sih ya nih
   the a an is are was were to of in on for and or with this that
   what how where when who why do does can could would should
   tolong mohon min admin bang kak gan halo hai hi hello pak bu`
    .split(/\s+/)
    .filter(Boolean)
);

let cache = { mtimeMs: 0, kb: null };

function loadKB() {
  try {
    const stat = fs.statSync(KB_PATH);
    if (cache.kb && cache.mtimeMs === stat.mtimeMs) return cache.kb;
    const raw = fs.readFileSync(KB_PATH, "utf-8");
    const kb = JSON.parse(raw);
    cache = { mtimeMs: stat.mtimeMs, kb };
    return kb;
  } catch (err) {
    if (err.code === "ENOENT") {
      console.warn(
        `[retrieval] Knowledge base belum ada di ${KB_PATH}. Jalankan "npm run crawl" dulu.`
      );
      return { chunks: [] };
    }
    throw err;
  }
}

function tokenize(text) {
  return (text.toLowerCase().match(/[a-z0-9À-ɏ+]+/g) || []).filter(
    (t) => t.length > 1 && !STOPWORDS.has(t)
  );
}

/**
 * Cari chunk knowledge base paling relevan terhadap pertanyaan.
 * @param {string} query pertanyaan user
 * @param {number} topK jumlah chunk yang dikembalikan
 * @returns {{url:string, title:string, text:string, score:number}[]}
 */
export function retrieveRelevantChunks(query, topK = 5) {
  const kb = loadKB();
  const chunks = kb.chunks || [];
  if (!chunks.length) return [];

  const queryTerms = tokenize(query);
  if (!queryTerms.length) return [];

  const scored = chunks.map((chunk) => {
    const chunkTokens = tokenize(`${chunk.title || ""} ${chunk.text}`);
    const chunkTermSet = new Set(chunkTokens);
    let score = 0;
    for (const term of queryTerms) {
      if (chunkTermSet.has(term)) score += 1;
      // bonus kecil kalau term muncul di judul (biasanya lebih relevan)
      if ((chunk.title || "").toLowerCase().includes(term)) score += 0.5;
    }
    // normalisasi ringan supaya chunk pendek tidak selalu menang karena kebetulan
    const normalized = score / Math.sqrt(chunkTokens.length + 1);
    return { ...chunk, score: normalized };
  });

  return scored
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);
}

export function knowledgeBaseStats() {
  const kb = loadKB();
  const sources = kb.sources || {};
  const sourceSummaries = Object.entries(sources).map(
    ([key, s]) => `${s.label || key}: ${s.pageCount ?? "?"} halaman (diambil ${s.crawledAt || "?"})`
  );
  return {
    pageCount: kb.pageCount || 0,
    chunkCount: kb.chunkCount || 0,
    crawledAt: kb.crawledAt || null,
    source: kb.source || null, // kompatibilitas mundur (format lama, satu sumber)
    sourceSummaries, // format baru: ringkasan per sumber (bisa lebih dari satu)
  };
}

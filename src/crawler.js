// Crawler: mengambil seluruh konten publik dari sebuah website (mengikuti link
// internal) dan menyimpannya sebagai knowledge base terstruktur di
// data/knowledge_base.json. Knowledge base ini yang dipakai bot WhatsApp
// (src/bot.js) untuk menjawab pertanyaan.
//
// MENDUKUNG BEBERAPA SUMBER SEKALIGUS (mis. website perusahaan DAN halaman
// resmi Department of Home Affairs) — setiap crawl ditandai dengan
// "source key" sendiri, dan hasilnya DIGABUNG ke knowledge_base.json yang
// sama tanpa menghapus sumber lain yang sudah ada (crawl ulang untuk source
// key yang sama akan MENGGANTI isi lama source itu saja).
//
// Cara pakai:
//   node src/crawler.js https://www.onederland.com.au
//   node src/crawler.js https://www.onederland.com.au --depth=3 --max=150
//
//   # sumber tambahan (mis. halaman resmi Home Affairs), dengan label &
//   # source-key sendiri supaya bot tahu ini sumber pemerintah, bukan
//   # perusahaan — lihat README bagian 5f untuk daftar halaman yang
//   # direkomendasikan:
//   node src/crawler.js https://immi.homeaffairs.gov.au/visas/getting-a-visa/visa-listing/partner-onshore \
//     --source-key=homeaffairs --source-label="Home Affairs (resmi pemerintah)" \
//     --path-prefix=/visas/getting-a-visa/visa-listing --depth=1 --max=40
//
// Bisa dijalankan ulang kapan saja untuk memperbarui knowledge base (per sumber).

import * as cheerio from "cheerio";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "..", "data");
const OUTPUT_FILE = path.join(DATA_DIR, "knowledge_base.json");

const args = process.argv.slice(2);
const startUrlArg = args.find((a) => !a.startsWith("--"));
const depthArg = args.find((a) => a.startsWith("--depth="));
const maxArg = args.find((a) => a.startsWith("--max="));
const sourceKeyArg = args.find((a) => a.startsWith("--source-key="));
const sourceLabelArg = args.find((a) => a.startsWith("--source-label="));
const pathPrefixArg = args.find((a) => a.startsWith("--path-prefix="));

const START_URL = startUrlArg || "https://www.onederland.com.au";
const MAX_DEPTH = depthArg ? parseInt(depthArg.split("=")[1], 10) : 3;
const MAX_PAGES = maxArg ? parseInt(maxArg.split("=")[1], 10) : 150;
const REQUEST_DELAY_MS = 400; // jangan bombardir server target
const CHUNK_SIZE = 800; // karakter per chunk
const CHUNK_OVERLAP = 120;

const startUrlObj = new URL(START_URL);
const ROOT_HOST = startUrlObj.host;

// "source key" dipakai untuk menandai chunk/halaman ini berasal dari sumber
// mana (supaya bisa digabung dengan sumber lain tanpa saling menimpa, dan
// supaya bot bisa membedakan "fakta perusahaan" vs "aturan resmi
// pemerintah" saat menjawab). Default: turunan dari hostname kalau tidak
// diisi manual lewat --source-key= — HARUS sama persis dengan
// deriveDefaultSourceKey() di bawah (dipakai juga saat migrasi format lama)
// supaya `npm run crawl -- https://www.onederland.com.au` tanpa --source-key
// tetap MENGGANTI source yang sama setiap kali, bukan membuat duplikat baru.
function deriveDefaultSourceKey(host) {
  return host.replace(/^www\./, "").replace(/[^a-z0-9]+/gi, "-");
}

const SOURCE_KEY = sourceKeyArg ? sourceKeyArg.split("=")[1] : deriveDefaultSourceKey(ROOT_HOST);
const SOURCE_LABEL = sourceLabelArg ? sourceLabelArg.split("=")[1] : ROOT_HOST;

// Opsional: batasi crawl hanya ke URL yang path-nya diawali prefix ini —
// penting untuk situs besar seperti immi.homeaffairs.gov.au supaya crawler
// tidak "kabur" mengikuti link ke seluruh isi situs pemerintah (jutaan
// halaman), cukup bagian yang relevan saja (mis. halaman visa listing).
const PATH_PREFIX = pathPrefixArg ? pathPrefixArg.split("=")[1] : null;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function normalizeUrl(rawUrl, base) {
  try {
    const u = new URL(rawUrl, base);
    u.hash = "";
    // buang query tracking umum supaya tidak duplikat crawl halaman yang sama
    ["utm_source", "utm_medium", "utm_campaign", "fbclid", "gclid"].forEach((p) =>
      u.searchParams.delete(p)
    );
    // hilangkan trailing slash biar konsisten (kecuali root)
    if (u.pathname.length > 1 && u.pathname.endsWith("/")) {
      u.pathname = u.pathname.slice(0, -1);
    }
    return u.toString();
  } catch {
    return null;
  }
}

function isCrawlable(url) {
  try {
    const u = new URL(url);
    if (u.host !== ROOT_HOST) return false;
    if (!/^https?:$/.test(u.protocol)) return false;
    if (PATH_PREFIX && !u.pathname.startsWith(PATH_PREFIX)) return false;
    const skipExt = /\.(pdf|jpg|jpeg|png|gif|svg|webp|zip|mp4|mp3|css|js|ico|woff|woff2|ttf|xml)$/i;
    if (skipExt.test(u.pathname)) return false;
    return true;
  } catch {
    return false;
  }
}

// Beberapa situs (terutama situs pemerintah seperti immi.homeaffairs.gov.au)
// memblokir request yang User-Agent-nya secara terang-terangan mengaku
// sebagai bot ("...Bot/1.0...") dengan HTTP 403, walau crawler ini hanya
// membaca halaman publik biasa (bukan melakukan apa pun yang mencurigakan).
// Untuk situs seperti itu, pakai User-Agent browser biasa lewat
// --user-agent=browser (atau string User-Agent custom lewat --user-agent=).
// Default tetap User-Agent yang jujur menyatakan diri sebagai bot, untuk
// situs yang tidak keberatan (mis. website perusahaan sendiri).
const userAgentArg = args.find((a) => a.startsWith("--user-agent="));
const BROWSER_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36";
const BOT_USER_AGENT = "Mozilla/5.0 (compatible; KnowledgeBaseBot/1.0; +https://www.onederland.com.au)";
const USER_AGENT = userAgentArg
  ? userAgentArg.split("=").slice(1).join("=") === "browser"
    ? BROWSER_USER_AGENT
    : userAgentArg.split("=").slice(1).join("=")
  : BOT_USER_AGENT;

async function fetchPage(url) {
  const res = await fetch(url, {
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "text/html,application/xhtml+xml",
      "Accept-Language": "en-AU,en;q=0.9,id;q=0.8",
    },
    redirect: "follow",
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const contentType = res.headers.get("content-type") || "";
  if (!contentType.includes("text/html")) throw new Error("bukan halaman HTML");
  return await res.text();
}

function extractContent(html, url) {
  const $ = cheerio.load(html);

  $("script, style, noscript, svg, iframe, nav, footer, header, form").remove();
  $("[aria-hidden='true']").remove();

  const title = $("title").first().text().trim() || $("h1").first().text().trim();

  const metaDescription = $('meta[name="description"]').attr("content") || "";

  // ambil teks dari elemen konten utama, fallback ke body
  const mainSelectors = ["main", "article", "#content", ".content", "body"];
  let container = null;
  for (const sel of mainSelectors) {
    if ($(sel).length) {
      container = $(sel).first();
      break;
    }
  }
  if (!container) container = $("body");

  const blocks = [];
  container.find("h1, h2, h3, h4, p, li, td, th, blockquote").each((_, el) => {
    const text = $(el).text().replace(/\s+/g, " ").trim();
    if (text && text.length > 1) blocks.push(text);
  });

  let text = blocks.join("\n");
  // fallback kalau selector di atas tidak menangkap apa-apa
  if (!text) text = container.text().replace(/\s+/g, " ").trim();

  const links = [];
  $("a[href]").each((_, el) => {
    const href = $(el).attr("href");
    const normalized = normalizeUrl(href, url);
    if (normalized) links.push(normalized);
  });

  return { title, metaDescription, text, links };
}

function chunkText(text, url, title) {
  const chunks = [];
  if (!text) return chunks;
  const len = text.length;
  let start = 0;

  while (start < len) {
    let end = Math.min(start + CHUNK_SIZE, len);
    // coba potong di batas spasi terdekat biar tidak memenggal kata, tapi
    // hanya jika masih tersisa banyak teks setelahnya
    if (end < len) {
      const slice = text.slice(start, end);
      const lastSpace = slice.lastIndexOf(" ");
      if (lastSpace > CHUNK_SIZE * 0.6) end = start + lastSpace;
    }

    const trimmed = text.slice(start, end).trim();
    if (trimmed.length > 30) {
      chunks.push({ url, title, text: trimmed });
    }

    if (end >= len) break; // sudah sampai akhir teks

    // pastikan posisi selalu maju, minimal 1 karakter, walau overlap besar
    const nextStart = end - CHUNK_OVERLAP;
    start = nextStart > start ? nextStart : start + Math.max(1, Math.floor(CHUNK_SIZE / 2));
  }

  return chunks;
}

/**
 * Baca knowledge_base.json yang sudah ada (kalau ada), dan konversi format
 * LAMA (satu sumber saja, tanpa `sources`/`sourceKey`) ke format BARU secara
 * otomatis supaya crawl pertama kali setelah update ini tidak kehilangan
 * data lama.
 */
async function loadExistingKB() {
  try {
    const raw = await fs.readFile(OUTPUT_FILE, "utf-8");
    const kb = JSON.parse(raw);
    if (kb.sources) return kb; // sudah format baru
    // format lama → migrasi: anggap semua isi lama berasal dari satu source,
    // key-nya diturunkan dari hostname `source` lama supaya PERSIS sama
    // dengan source key yang akan dipakai saat crawl ulang situs yang sama
    // tanpa --source-key (lihat deriveDefaultSourceKey di atas) — kalau
    // tidak, crawl ulang akan dianggap sumber BARU dan datanya dobel.
    let legacyKey = "onederland";
    try {
      if (kb.source) legacyKey = deriveDefaultSourceKey(new URL(kb.source).host);
    } catch {
      // kb.source tidak valid sebagai URL — pakai fallback "onederland"
    }
    const pages = (kb.pages || []).map((p) => ({ ...p, sourceKey: legacyKey, sourceLabel: kb.source || "onederland.com.au" }));
    const chunks = (kb.chunks || []).map((c) => ({ ...c, sourceKey: legacyKey, sourceLabel: kb.source || "onederland.com.au" }));
    return {
      sources: {
        [legacyKey]: {
          label: kb.source || "onederland.com.au",
          url: kb.source || "",
          crawledAt: kb.crawledAt || null,
          pageCount: pages.length,
          chunkCount: chunks.length,
        },
      },
      pages,
      chunks,
    };
  } catch {
    return { sources: {}, pages: [], chunks: [] };
  }
}

async function crawl() {
  console.log(`Mulai crawl dari: ${START_URL}`);
  console.log(`Source key: ${SOURCE_KEY} (label: "${SOURCE_LABEL}")`);
  if (PATH_PREFIX) console.log(`Dibatasi hanya path yang diawali: ${PATH_PREFIX}`);
  console.log(`Depth maksimum: ${MAX_DEPTH}, halaman maksimum: ${MAX_PAGES}`);
  console.log(`User-Agent: ${USER_AGENT}`);

  const visited = new Set();
  const queue = [{ url: normalizeUrl(START_URL, START_URL), depth: 0 }];
  const pages = [];

  while (queue.length && visited.size < MAX_PAGES) {
    const { url, depth } = queue.shift();
    if (!url || visited.has(url)) continue;
    visited.add(url);

    try {
      const html = await fetchPage(url);
      const { title, metaDescription, text, links } = extractContent(html, url);

      if (text && text.length > 40) {
        pages.push({ url, title, metaDescription, text, sourceKey: SOURCE_KEY, sourceLabel: SOURCE_LABEL });
        console.log(`[OK] (${visited.size}/${MAX_PAGES}, depth ${depth}) ${url} — "${title}"`);
      } else {
        console.log(`[SKIP: konten kosong] ${url}`);
      }

      if (depth < MAX_DEPTH) {
        for (const link of links) {
          if (isCrawlable(link) && !visited.has(link)) {
            queue.push({ url: link, depth: depth + 1 });
          }
        }
      }
    } catch (err) {
      console.log(`[GAGAL] ${url} — ${err.message}`);
    }

    await sleep(REQUEST_DELAY_MS);
  }

  // bangun daftar chunk untuk retrieval
  const newChunks = [];
  for (const page of pages) {
    const chunks = chunkText(page.text, page.url, page.title).map((c) => ({
      ...c,
      sourceKey: SOURCE_KEY,
      sourceLabel: SOURCE_LABEL,
    }));
    newChunks.push(...chunks);
  }

  // Gabung dengan knowledge base yang sudah ada: buang entri LAMA dari
  // source key yang sama (digantikan hasil crawl ini), pertahankan semua
  // source key lain apa adanya.
  const existing = await loadExistingKB();

  // UPDATE 2026-12-02 (v17): PENGAMAN untuk crawl ulang otomatis harian.
  // Kalau website sedang lambat/down saat crawl (mis. jam 3 pagi) dan cuma
  // sebagian kecil halaman yang berhasil diambil, hasil itu TIDAK disimpan
  // -- knowledge base lama yang lengkap tetap dipakai. Batas: minimal 60%
  // dari jumlah halaman crawl sebelumnya untuk sumber yang sama (hanya
  // berlaku kalau crawl sebelumnya >= 10 halaman). Lewati pengaman ini
  // dengan flag --force (mis. kalau website memang sengaja dirampingkan).
  const previousCount = existing.sources?.[SOURCE_KEY]?.pageCount || 0;
  const force = process.argv.includes("--force");
  if (!force && previousCount >= 10 && pages.length < Math.ceil(previousCount * 0.6)) {
    console.error(
      `\n[PENGAMAN] Crawl kali ini cuma dapat ${pages.length} halaman, jauh di bawah crawl sebelumnya (${previousCount} halaman). ` +
        `Kemungkinan website sedang bermasalah -- hasil TIDAK disimpan, knowledge base lama tetap dipakai. ` +
        `Kalau jumlah halaman website memang berkurang, jalankan ulang dengan --force.`
    );
    process.exit(2);
  }

  const keptPages = existing.pages.filter((p) => p.sourceKey !== SOURCE_KEY);
  const keptChunks = existing.chunks.filter((c) => c.sourceKey !== SOURCE_KEY);

  const allPages = [...keptPages, ...pages];
  const allChunks = [...keptChunks, ...newChunks];

  const sources = {
    ...existing.sources,
    [SOURCE_KEY]: {
      label: SOURCE_LABEL,
      url: START_URL,
      crawledAt: new Date().toISOString(),
      pageCount: pages.length,
      chunkCount: newChunks.length,
    },
  };

  const knowledgeBase = {
    sources,
    // field ini dipertahankan untuk kompatibilitas mundur (mis. tampilan
    // status singkat di bot.js) — merangkum SEMUA sumber, bukan cuma yang
    // baru saja di-crawl
    pageCount: allPages.length,
    chunkCount: allChunks.length,
    crawledAt: new Date().toISOString(),
    pages: allPages,
    chunks: allChunks,
  };

  await fs.mkdir(DATA_DIR, { recursive: true });
  // v17: tulis ke file sementara dulu lalu ganti nama (atomic) -- supaya bot
  // yang sedang berjalan tidak pernah membaca knowledge base setengah jadi.
  const tmpFile = `${OUTPUT_FILE}.tmp`;
  await fs.writeFile(tmpFile, JSON.stringify(knowledgeBase, null, 2), "utf-8");
  try {
    await fs.rename(tmpFile, OUTPUT_FILE);
  } catch (err) {
    // Windows kadang menolak rename kalau file sedang dibaca proses lain --
    // fallback tulis langsung (perilaku lama).
    console.warn(`Rename gagal (${err.code}), menulis langsung ke ${OUTPUT_FILE}.`);
    await fs.writeFile(OUTPUT_FILE, JSON.stringify(knowledgeBase, null, 2), "utf-8");
    await fs.rm(tmpFile, { force: true });
  }

  console.log(`\nSelesai untuk sumber "${SOURCE_KEY}". ${pages.length} halaman, ${newChunks.length} chunk teks.`);
  console.log(`Total knowledge base sekarang (semua sumber): ${allPages.length} halaman, ${allChunks.length} chunk.`);
  console.log(`Disimpan ke: ${OUTPUT_FILE}`);
}

crawl()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("Crawler gagal total:", err);
    process.exit(1);
  });

/**
 * Crawls the Ministry of Agriculture bird illustration website,
 * matches species pages, extracts ecological information,
 * caches source HTML, and generates processing status reports.
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  statSync,
} from "node:fs";
import { resolve } from "node:path";
import {
  MOA_BASE,
  moaPage,
  parseMoaIndex,
  parseMoaPage,
  matchMoa,
  deriveMoaEcology,
  type MoaEntry,
} from "../src/moa";
import {
  root,
  argumentsOf,
  has,
  read,
  save,
  getText,
  candidates,
  mergeAutomatic,
  type MoaResult,
} from "./automation-common";
import { toCsv } from "../src/export";

const out = "data/automatic/moa-profiles.json";

const results = Object.fromEntries(
  Object.entries(read<Record<string, MoaResult>>(out, {})).filter(([, r]) =>
    ["api_names_v1", "api_names_v2"].includes(r.matchPolicy),
  ),
);

const cache = resolve(root, "data/api-cache/moa"),
  replay = argumentsOf("html-dir"),
  refresh = has("refresh");
mkdirSync(cache, { recursive: true });
const all = candidates(),
  limit = Number(argumentsOf("limit") ?? all.length),
  target = argumentsOf("taxon");
const selected = all
  .filter((c) => !target || c.taxonId === target)
  .slice(0, Math.max(0, limit));
let cacheHits = 0,
  networkRequests = 0;
async function html(name: string, url: string) {
  const path = resolve(replay ?? cache, name);
  if (
    replay ||
    has("offline") ||
    (!refresh &&
      existsSync(path) &&
      Date.now() - statSync(path).mtimeMs < 7 * 86400000)
  ) {
    if (!existsSync(path)) throw Error("MISSING_HTML_CACHE: " + name);
    cacheHits++;
    return {
      text: readFileSync(path, "utf8"),
      at: statSync(path).mtime.toISOString(),
    };
  }
  networkRequests++;
  const text = await getText(url);
  writeFileSync(path, text);
  return { text, at: new Date().toISOString() };
}
let index: MoaEntry[] = [],
  indexError = "";
try {
  const seen = new Set<string>();
  for (let i = 1; i <= 10; i++) {
    const url =
      MOA_BASE +
      "/theme_list.php?theme=bird_illustration&page=" +
      i +
      "&display_num=80";
    const info = await html("list-" + i + ".html", url),
      entries = parseMoaIndex(info.text);
    if (!entries.length) throw Error("索引頁未辨識到物種；網站結構可能改變");
    if (entries.every((e) => seen.has(e.id))) throw Error("索引分頁重複，停止");
    for (const e of entries)
      if (!seen.has(e.id)) {
        seen.add(e.id);
        index.push(e);
      }
    if (!new RegExp("page=" + (i + 1) + "(?:&|&amp;)").test(info.text)) break;
    if (i === 10) throw Error("索引超過安全分頁上限");
  }
} catch (e) {
  indexError = String(e);
  console.error("農業部索引失敗", indexError);
}
if (index.length) save("data/automatic/moa-index.json", index);
const pages = new Map<string, ReturnType<typeof parseMoaPage> | Error>();
let blocked = false;

for (const c of selected) {
  const base = {
    scientificName: c.scientificName,
    checkedAt: new Date().toISOString(),
    matchPolicy: "api_names_v2" as const,
  };
  let selectedEntry: MoaEntry | undefined;
  try {
    if (indexError) throw Error(indexError);
    if (blocked) throw Error("網站拒絕／限流，已停止本次請求");

    const match = matchMoa(c, index);
    if (!match.match) {
      results[c.taxonId] = {
        ...base,
        status: match.review.length ? "needs_review" : "no_source",
        reason: match.reason,
        review: match.review,
      };
      continue;
    }
    const { entry, scope } = match.match;
    selectedEntry = entry;
    if (!pages.has(entry.id)) {
      try {
        const x = await html(entry.id + ".html", moaPage(entry.id));
        pages.set(entry.id, parseMoaPage(x.text, entry, x.at));
      } catch (e) {
        pages.set(entry.id, new Error(String(e)));
      }
    }
    const page = pages.get(entry.id)!;
    if (page instanceof Error) throw page;

    results[c.taxonId] = {
      ...base,
      status: "automatic_rules",
      reason: match.reason,
      profile: deriveMoaEcology(page, scope),
    };
  } catch (e) {
    const reason = String(e);

    if (/HTTP (403|429)/.test(reason)) {
      blocked = true;
    }

    results[c.taxonId] = {
      ...base,
      status: reason.includes("MISSING_HTML_CACHE") ? "needs_fetch" : "error",
      reason,
      review: selectedEntry ? [selectedEntry] : undefined,
    };
  }
  console.log(c.taxonId, c.scientificName, results[c.taxonId].status);
}
save(out, results);
const rows = all.map((c) => {
  const r = results[c.taxonId];
  return [
    c.taxonId,
    c.scientificName,
    r?.status ?? "not_checked",
    r?.reason ?? "",
    r?.profile?.sourceUrl ?? "",
    r?.profile?.scope ?? "",
    r?.checkedAt ?? "",
    JSON.stringify(r?.review ?? []),
  ];
});

writeFileSync(
  resolve(root, "data/automatic/moa-report.csv"),
  toCsv({
    headers: [
      "Taxon ID",
      "學名",
      "狀態",
      "說明",
      "來源",
      "適用範圍",
      "檢查時間",
      "待審候選來源",
    ],
    rows,
  }),
);
mergeAutomatic();
console.log(
  "農業部索引",
  index.length,
  "本次處理",
  selected.length,
  "狀態",
  Object.fromEntries(
    [...new Set(rows.map((r) => r[2]))].map((s) => [
      s,
      rows.filter((r) => r[2] === s).length,
    ]),
  ),
);
if (
  indexError ||
  selected.some((c) =>
    ["error", "stale", "needs_fetch"].includes(results[c.taxonId]?.status),
  )
)
  process.exitCode = 2;

const valid = all.map((c) =>
  results[c.taxonId]?.scientificName === c.scientificName
    ? results[c.taxonId]
    : undefined,
);
console.table(
  [
    "automatic_rules",
    "needs_review",
    "no_source",
    "needs_fetch",
    "error",
    "not_checked",
  ].map((status) => ({
    狀態: status,
    數量: valid.filter((r) => (r?.status ?? "not_checked") === status).length,
  })),
);
const profiles = valid
  .filter((r) => r?.status === "automatic_rules")
  .map((r) => r?.profile);
console.table(
  (
    [
      "habitat",
      "elevation",
      "features",
      "diet",
      "behavior",
      "residency",
      "abundance",
      "soundLinks",
    ] as const
  ).map((field) => ({
    欄位: field,
    覆蓋: profiles.filter((r) => r?.[field]?.length).length,
    候選: all.length,
  })),
);
console.log("HTML 快取讀取", cacheHits, "網路請求工作", networkRequests);

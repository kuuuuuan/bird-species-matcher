/**
 * Queries the TBIA V2 occurrence API for bird photographs
 * and audio recordings, validates species identities and media
 * licenses, and generates structured media results and reports.
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  tbiaQuery,
  parseTbiaPage,
  normalizeTbia,
  tbiaAsset,
} from "../src/tbia";
import {
  root,
  argumentsOf,
  has,
  read,
  save,
  getText,
  candidates,
  mergeAutomatic,
  type TbiaResult,
} from "./automation-common";
import { toCsv } from "../src/export";
import type { TbiaMediaLink } from "../src/types";
const out = "data/automatic/tbia-media.json",
  results = read<Record<string, TbiaResult>>(out, {});
const all = candidates(),
  taxon = argumentsOf("taxon"),
  limit = Number(argumentsOf("limit") ?? all.length);
const maxPages = Math.max(
  1,
  Math.min(10, Number(argumentsOf("pages") ?? 2) || 2),
);
const selected = all
  .filter((c) => !taxon || taxon === c.taxonId)
  .slice(0, Math.max(0, limit));
let failures = 0,
  blocked = false,
  cacheHits = 0;
const run = {
  audio: { queried: 0, found: 0, notFound: 0, failed: 0, bounded: 0 },
  image: { queried: 0, found: 0, notFound: 0, failed: 0, bounded: 0 },
};
console.log("TBIA V2：公開 API；候選", selected.length);
for (const c of selected) {
  if (blocked) break;
  const old =
    results[c.taxonId]?.scientificName === c.scientificName
      ? results[c.taxonId]
      : undefined;
  if (
    !has("refresh") &&
    old &&
    ["ready", "link_only", "no_records", "bounded"].includes(old.status) &&
    Date.now() - Date.parse(old.checkedAt) < 7 * 86400000
  ) {
    cacheHits++;
    continue;
  }
  const links: TbiaMediaLink[] = [],
    kindStatus: Record<string, string> = {},
    notes: string[] = [];
  for (const kind of ["audio", "image"] as const) {
    if (blocked) {
      kindStatus[kind] = "not_checked";
      links.push(...(old?.links.filter((l) => l.kind === kind) ?? []));
      continue;
    }
    run[kind].queried++;
    try {
      let url: string | null = tbiaQuery(c.taxonId, kind),
        page = 0,
        records = 0;
      const found: TbiaMediaLink[] = [],
        visited = new Set<string>();
      while (url && page < maxPages) {
        if (visited.has(url)) throw Error("分頁網址重複");
        visited.add(url);
        const r = parseTbiaPage(JSON.parse(await getText(url, 1600)));
        records += r.data.length;
        found.push(...normalizeTbia(r.data, c, kind));
        url = r.next;
        page++;
      }
      failures = 0;
      const media = [...new Map(found.map((l) => [l.url, l])).values()].slice(
        0,
        20,
      );
      links.push(...media);
      if (media.length) run[kind].found++;
      else if (!url) run[kind].notFound++;
      if (url) run[kind].bounded++;
      kindStatus[kind] = url
        ? "bounded"
        : media.length
          ? media.some((l) => l.embeddable)
            ? "ready"
            : "link_only"
          : records
            ? "no_verified_media"
            : "no_records";
      notes.push(
        kind +
          ": " +
          kindStatus[kind] +
          "（" +
          records +
          " 筆紀錄；" +
          media.length +
          " 媒體）",
      );
    } catch (e) {
      run[kind].failed++;
      failures++;
      const msg = String(e);
      kindStatus[kind] = old?.links.some((l) => l.kind === kind)
        ? "stale"
        : "error";
      links.push(...(old?.links.filter((l) => l.kind === kind) ?? []));
      notes.push(kind + ": " + msg);
      if (/HTTP (403|429)/.test(msg) || failures >= 3) blocked = true;
    }
  }
  const values = Object.values(kindStatus);
  const status = values.some((v) =>
    ["error", "stale", "not_checked"].includes(v),
  )
    ? links.length
      ? "stale"
      : "error"
    : values.includes("bounded")
      ? "bounded"
      : links.length
        ? links.some((l) => l.embeddable)
          ? "ready"
          : "link_only"
        : values.includes("no_verified_media")
          ? "no_verified_media"
          : "no_records";
  results[c.taxonId] = {
    scientificName: c.scientificName,
    status,
    checkedAt: new Date().toISOString(),
    note: notes.join("；"),
    links,
    kindStatus,
    image: tbiaAsset(links, "image"),
    audio: tbiaAsset(links, "audio"),
  };
  save(out, results);
  console.log(c.taxonId, c.scientificName, status, notes.join("；"));
}
save(out, results);
const rows = all.map((c) => {
  const r = results[c.taxonId];
  return [
    c.taxonId,
    c.scientificName,
    r?.status ?? "not_checked",
    r?.kindStatus?.audio ?? "not_checked",
    r?.kindStatus?.image ?? "not_checked",
    String(r?.links.length ?? 0),
    r?.note ?? "",
    r?.checkedAt ?? "",
  ];
});
writeFileSync(
  resolve(root, "data/automatic/tbia-report.csv"),
  toCsv({
    headers: [
      "Taxon ID",
      "學名",
      "狀態",
      "聲音",
      "圖像",
      "媒體連結數",
      "說明",
      "檢查時間",
    ],
    rows,
  }),
);
mergeAutomatic();
if (blocked)
  console.error(
    "API 連續失敗或拒絕請求，已停止；其他候選保留未查詢／既有狀態。",
  );
if (
  blocked ||
  selected.some((c) => ["error", "stale"].includes(results[c.taxonId]?.status))
)
  process.exitCode = 2;

console.table(
  (["image", "audio"] as const).map((kind) => ({
    來源: "TBIA " + kind,
    查詢: run[kind].queried,
    取得: run[kind].found,
    無符合資料: run[kind].notFound,
    失敗: run[kind].failed,
    分頁受限: run[kind].bounded,
    快取: cacheHits,
    未執行: selected.length - cacheHits - run[kind].queried,
    最終有連結: all.filter(
      (c) =>
        results[c.taxonId]?.scientificName === c.scientificName &&
        results[c.taxonId]?.links.some((l) => l.kind === kind),
    ).length,
  })),
);

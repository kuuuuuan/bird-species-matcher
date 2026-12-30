/**
 * Exports all candidates, unresolved review records, observation records,
 * compact worksheets, and printable HTML using optional human selections.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import {
  candidateTable,
  observationTable,
  printHtml,
  reviewTable,
  toCsv,
  type ExportScope,
} from "../src/export";
import { catalogStats } from "../src/catalog";
import type { BirdItem, SpeciesSelections } from "../src/types";

const root = resolve(import.meta.dirname, "..");
const dataset = JSON.parse(
  readFileSync(resolve(root, "public/data/birds.json"), "utf8"),
) as { rows: Record<string, string>[]; items: BirdItem[] };
const selectionFile = process.argv
  .find((a) => a.startsWith("--selections="))
  ?.slice("--selections=".length);
const selections: SpeciesSelections = selectionFile
  ? JSON.parse(readFileSync(resolve(selectionFile), "utf8"))
  : { datasetVersion: "v1", records: {} };
const out = resolve(root, "data/reviewed");
mkdirSync(out, { recursive: true });
for (const [scope, title] of [
  ["all", "全部鳥種候選確認表"],
  ["pending", "待人工確認審核表"],
  ["ambiguous", "所有多候選確認表（含已確認）"],
] as [ExportScope, string][]) {
  const full = candidateTable(dataset.items, selections, scope);
  const compact = reviewTable(dataset.items, selections, scope);
  writeFileSync(
    resolve(out, "birds-" + scope + "-candidates.csv"),
    toCsv(full),
    "utf8",
  );
  writeFileSync(
    resolve(out, "birds-" + scope + "-review-compact.csv"),
    toCsv(compact),
    "utf8",
  );
  writeFileSync(
    resolve(out, "birds-" + scope + "-review-print.html"),
    printHtml(compact, title),
    "utf8",
  );
  console.log(
    scope + ": " + full.rows.length + " 列（完整 CSV、精簡 CSV、列印 HTML）",
  );
}
const observations = observationTable(dataset.rows, dataset.items, selections);
writeFileSync(resolve(out, "birds-reviewed.csv"), toCsv(observations), "utf8");
const stats = catalogStats(dataset.items, selections);
console.log("觀測紀錄：" + observations.rows.length + " 列");
console.log(
  "原觀測名：" +
    stats.observed +
    "；候選分類群：" +
    stats.taxa +
    "；唯一候選：" +
    stats.unique +
    "；待人工確認：" +
    stats.pending +
    "；已人工確認：" +
    stats.confirmed +
    "；查無：" +
    stats.not_found +
    "；API 失敗：" +
    stats.fetch_failed,
);
console.log("輸出目錄：", out);

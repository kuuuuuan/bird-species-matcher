/**
 * Reads and cleans raw bird observation CSV data, normalizes
 * bird names, aggregates observation counts by survey route,
 * and generates the initial dataset for species matching.
 */
import { readFileSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import iconv from "iconv-lite";
import { parse } from "csv-parse/sync";
import { createHash } from "node:crypto";
import { normalizeBirdName } from "../src/catalog";

const root = resolve(import.meta.dirname, "..");
const inputPath = resolve(root, "data/raw/birds.csv");

function readCsvText(path: string): string {
  const bytes = readFileSync(path);
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xef &&
    bytes[1] === 0xbb &&
    bytes[2] === 0xbf
  ) {
    return bytes.toString("utf8").replace(/^\ufeff/, "");
  }
  const utf8 = bytes.toString("utf8");
  const replacementCount = (utf8.match(/\ufffd/g) ?? []).length;
  if (replacementCount === 0 && /[\u4E00-\u9FFF]/u.test(utf8)) return utf8;
  return iconv.decode(bytes, "cp950");
}

function stableId(name: string): string {
  const hash = createHash("sha1")
    .update(name)
    .digest("hex")
    .slice(0, 8)
    .toUpperCase();
  return `BIRD-${hash}`;
}

if (!existsSync(inputPath)) throw new Error(`找不到原始檔案: ${inputPath}`);

const text = readCsvText(inputPath);
const records = parse(text, {
  columns: false,
  relax_quotes: true,
  relax_column_count: true,
  skip_empty_lines: true,
  bom: false,
}) as string[][];

if (records.length < 2) throw new Error("birds.csv 沒有足夠資料列");

const headers = records[0]
  .map((value) => value.trim())
  .filter(
    (value, index, values) =>
      value !== "" ||
      values.slice(index + 1).some((laterValue) => laterValue.trim() !== ""),
  );
const birdHeaderIndex = headers.findIndex((value) => value === "鳥種");
const routeHeaderIndex = headers.findIndex((value) => value === "樣線");
if (birdHeaderIndex < 0 || routeHeaderIndex < 0) {
  throw new Error("birds.csv 必須包含「鳥種」與「樣線」欄位");
}

const rows: Record<string, string>[] = [];
const grouped = new Map<
  string,
  {
    originalName: string;
    normalizedName: string;
    totalCount: number;
    routeCounts: Record<string, number>;
  }
>();

for (const record of records.slice(1)) {
  if (!record.some((value) => value?.trim())) continue;
  const row: Record<string, string> = {};
  headers.forEach((header, index) => {
    row[header] = (record[index] ?? "").trim();
  });
  const originalName = (record[birdHeaderIndex] ?? "").trim();
  if (
    !originalName ||
    originalName.startsWith("鳥種數量") ||
    /^合計|總計/.test(originalName)
  )
    continue;

  rows.push(row);
  const normalizedName = normalizeBirdName(originalName);
  const routeName = (record[routeHeaderIndex] ?? "").trim();
  const existing = grouped.get(normalizedName) ?? {
    originalName,
    normalizedName,
    totalCount: 0,
    routeCounts: {} as Record<string, number>,
  };
  existing.totalCount += 1;
  if (routeName)
    existing.routeCounts[routeName] =
      (existing.routeCounts[routeName] ?? 0) + 1;
  grouped.set(normalizedName, existing);
}

const items = [...grouped.entries()].map(([normalizedName, value]) => ({
  reviewId: stableId(normalizedName),
  originalName: value.originalName,
  normalizedName,
  totalCount: value.totalCount,
  routeCounts: value.routeCounts,
  candidates: [],
  candidateStatus: "fetch_failed" as const,
}));

const processedDir = resolve(root, "data/processed");
mkdirSync(processedDir, { recursive: true });
mkdirSync(resolve(root, "public/data"), { recursive: true });
writeFileSync(
  resolve(processedDir, "birds.json"),
  JSON.stringify({ rows, items }, null, 2),
  "utf8",
);

console.log(
  `已讀取 ${rows.length} 筆觀測列，產生 ${items.length} 個不重複鳥種。`,
);

console.table([
  {
    CSV資料列: records.length - 1,
    有效觀測: rows.length,
    排除: records.length - 1 - rows.length,
    唯一鳥名: items.length,
    樣線數: new Set(items.flatMap((i) => Object.keys(i.routeCounts))).size,
  },
]);

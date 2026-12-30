/**
 * Queries the TaiCOL API to match observed bird names with
 * scientific names and taxon identifiers, preserving multiple
 * candidates for subsequent human verification.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { taxonPageUrl } from "../src/catalog";

interface RawTaxon {
  taxon_id?: string;
  simple_name?: string;
  common_name_c?: string;
  alternative_name_c?: string;
  rank?: string;
  taxon_status?: string;
  higher_taxa?: Array<{ rank?: string; simple_name?: string }>;
}

interface Candidate {
  taxonId: string;
  commonName: string;
  scientificName: string;
  rank: string;
  family: string;
  status: string;
  sourceUrl: string;
}

const root = resolve(import.meta.dirname, "..");
const preparedPath = resolve(root, "data/processed/birds.json");
if (!existsSync(preparedPath)) throw new Error("請先執行 npm run prepare:data");

const prepared = JSON.parse(readFileSync(preparedPath, "utf8")) as {
  rows: Array<Record<string, string>>;
  items: Array<{
    reviewId: string;
    originalName: string;
    normalizedName: string;
    totalCount: number;
    routeCounts: Record<string, number>;
    candidates: Candidate[];
    candidateStatus: "unique" | "multiple" | "not_found" | "fetch_failed";
  }>;
};

async function fetchJson(url: string): Promise<any> {
  let lastError: Error | null = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(60_000),
      });
      if (!response.ok)
        throw new Error(`TaiCOL 回應 ${response.status}: ${url}`);
      const payload = await response.json();
      if (payload.status?.code && payload.status.code !== 200) {
        throw new Error(
          `TaiCOL 回應 ${payload.status.code}: ${payload.status.message ?? "未知錯誤"}`,
        );
      }
      return payload;
    } catch (error) {
      lastError = error as Error;
      await new Promise((resolvePromise) =>
        setTimeout(resolvePromise, attempt * 500),
      );
    }
  }
  throw lastError ?? new Error(`TaiCOL 查詢失敗: ${url}`);
}

async function loadAllTaiwanBirdTaxa(): Promise<RawTaxon[]> {
  const taxa: RawTaxon[] = [];
  const limit = 100;
  let offset = 0;
  let total = 1;

  while (offset < total) {
    const url = `https://api.taicol.tw/v2/taxon?taxon_group=Aves&is_in_taiwan=true&limit=${limit}&offset=${offset}`;
    const payload = await fetchJson(url);
    total = Number(payload.info?.total ?? payload.data?.length ?? 0);
    const page = Array.isArray(payload.data) ? payload.data : [];
    taxa.push(...page);
    offset += limit;
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 120));
  }
  return taxa;
}

function normalizeForSearch(value: string): string {
  return value.replace(/臺/g, "台").trim();
}

function candidateFromTaxon(taxon: RawTaxon): Candidate | null {
  if (!taxon.taxon_id || !taxon.simple_name || !taxon.common_name_c)
    return null;
  const family =
    taxon.higher_taxa?.find((item) => item.rank === "Family")?.simple_name ??
    "";
  return {
    taxonId: taxon.taxon_id,
    commonName: taxon.common_name_c,
    scientificName: taxon.simple_name,
    rank: taxon.rank ?? "",
    family,
    status: taxon.taxon_status ?? "",
    sourceUrl: taxonPageUrl(taxon.taxon_id),
  };
}

const nameMatchCache = new Map<string, Candidate[]>();
for (const item of prepared.items) {
  const cacheKey = normalizeForSearch(item.normalizedName);
  let candidates: Candidate[] = [];
  let lookupFailed = false;
  try {
    if (!nameMatchCache.has(cacheKey)) {
      const payload = await fetchJson(
        `https://api.taicol.tw/v2/nameMatch?name=${encodeURIComponent(item.normalizedName)}`,
      );
      if (!Array.isArray(payload.data))
        throw new Error("TaiCOL nameMatch 回傳缺少 data 陣列");
      const matches = payload.data;
      const taxonIds: string[] = [];
      for (const match of matches as Array<{ taxon_id?: unknown }>) {
        const taxonId = String(match.taxon_id ?? "");
        if (!taxonId) throw new Error("TaiCOL nameMatch 候選缺少 taxon_id");
        if (!taxonIds.includes(taxonId)) taxonIds.push(taxonId);
      }
      const resolved: Candidate[] = [];
      for (const taxonId of taxonIds) {
        const detail = await fetchJson(
          `https://api.taicol.tw/v2/taxon?taxon_id=${encodeURIComponent(taxonId)}&limit=10`,
        );
        const taxon = Array.isArray(detail.data)
          ? (detail.data[0] as RawTaxon | undefined)
          : undefined;
        const candidate = taxon ? candidateFromTaxon(taxon) : null;
        if (!candidate || candidate.taxonId !== taxonId)
          throw new Error("TaiCOL 候選明細不完整或 ID 不符：" + taxonId);
        resolved.push(candidate);
      }
      nameMatchCache.set(cacheKey, resolved);
    }
    candidates = nameMatchCache.get(cacheKey) ?? [];
  } catch (error) {
    lookupFailed = true;
    console.warn(
      `TaiCOL 查詢「${item.normalizedName}」失敗：${(error as Error).message}`,
    );
  }

  item.candidates = candidates;
  item.candidateStatus =
    candidates.length === 0
      ? lookupFailed
        ? "fetch_failed"
        : "not_found"
      : candidates.length === 1
        ? "unique"
        : "multiple";
  await new Promise((resolvePromise) => setTimeout(resolvePromise, 40));
}

mkdirSync(resolve(root, "public/data"), { recursive: true });
mkdirSync(resolve(root, "data/reviewed"), { recursive: true });
writeFileSync(
  resolve(root, "public/data/birds.json"),
  JSON.stringify({ rows: prepared.rows, items: prepared.items }, null, 2),
  "utf8",
);
writeFileSync(
  resolve(root, "public/data/candidates.json"),
  JSON.stringify(
    prepared.items.map((item) => ({
      reviewId: item.reviewId,
      originalName: item.originalName,
      candidates: item.candidates,
    })),
    null,
    2,
  ),
  "utf8",
);

console.log(`已處理 ${prepared.items.length} 個審核項目。`);

console.table(
  ["unique", "multiple", "not_found", "fetch_failed"].map((status) => ({
    狀態: status,
    審核項目: prepared.items.filter((i) => i.candidateStatus === status).length,
  })),
);
console.log(
  "唯一候選分類群：",
  new Set(prepared.items.flatMap((i) => i.candidates.map((c) => c.taxonId)))
    .size,
);

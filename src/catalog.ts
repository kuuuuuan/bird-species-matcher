/**
 * Provides bird name normalization, candidate resolution,
 * manual verification requirements, TaiCOL reference URLs,
 * and scientific identity matching utilities.
 */
import type { BirdItem, Candidate, SpeciesSelections } from "./types";

export function resolveCandidate(
  item: BirdItem,
  selectedTaxonId?: string,
): Candidate | null {
  if (item.candidates.length === 1) return item.candidates[0];
  if (!selectedTaxonId) return null;
  return (
    item.candidates.find(
      (candidate) => candidate.taxonId === selectedTaxonId,
    ) ?? null
  );
}

export function requiresManualChoice(item: BirdItem): boolean {
  return item.candidates.length > 1;
}

export function taxonPageUrl(taxonId: string): string {
  return `https://taicol.tw/zh-hant/taxon/${encodeURIComponent(taxonId)}`;
}

export function normalizeBirdName(value: string): string {
  return value
    .replace(/臺/g, "台")
    .replace(/台灣竹雞/g, "臺灣竹雞")
    .replace(/台灣擬啄木/g, "臺灣擬啄木")
    .trim();
}

export function matchesScientificIdentity(
  scientificName: string,
  sourceText: string,
): boolean {
  const [genus, species] = scientificName.trim().toLowerCase().split(/\s+/);
  if (!genus || !species) return false;
  const normalizedText = sourceText.replace(/[_-]/g, " ").toLowerCase();
  const escapedIdentity = `${genus} ${species}`.replace(
    /[.*+?^${}()|[\]\\]/g,
    "\\$&",
  );
  return new RegExp(`(^|[^a-z])${escapedIdentity}($|[^a-z])`).test(
    normalizedText,
  );
}

// Keep match status separate from the raw number of possible classifications.
export type ReviewStatus =
  "unique" | "pending" | "confirmed" | "not_found" | "fetch_failed";
export const REVIEW_LABELS: Record<ReviewStatus, string> = {
  unique: "唯一候選",
  pending: "待人工確認",
  confirmed: "已人工確認",
  not_found: "查無符合鳥種，請人工填寫學名",
  fetch_failed: "API 查詢失敗，需重新查詢",
};
export function reviewStatus(
  item: BirdItem,
  selections: SpeciesSelections,
): ReviewStatus {
  if (!item.candidates.length)
    return item.candidateStatus === "fetch_failed"
      ? "fetch_failed"
      : "not_found";
  if (item.candidates.length === 1) return "unique";
  return resolveCandidate(item, selections.records[item.reviewId]?.taxonId)
    ? "confirmed"
    : "pending";
}
export function needsReview(
  item: BirdItem,
  selections: SpeciesSelections,
): boolean {
  const status = reviewStatus(item, selections);
  return status === "pending" || status === "not_found";
}
export function manualName(item: BirdItem, selections: SpeciesSelections) {
  return reviewStatus(item, selections) === "not_found"
    ? selections.manualNames?.[item.reviewId]
    : undefined;
}
export function catalogStats(items: BirdItem[], selections: SpeciesSelections) {
  const stats = {
    observed: items.length,
    taxa: new Set(items.flatMap((i) => i.candidates.map((c) => c.taxonId)))
      .size,
    unique: 0,
    pending: 0,
    confirmed: 0,
    not_found: 0,
    fetch_failed: 0,
  };
  for (const i of items) stats[reviewStatus(i, selections)]++;
  return stats;
}

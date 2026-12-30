/**
 * Loads, saves, and migrates human species verification
 * decisions using the browser's LocalStorage.
 */
import type { SpeciesSelections } from "./types";

export const STORAGE_KEY = "bird-species-matcher-selections-v2";
export const LEGACY_STORAGE_KEY = "bird-species-matcher-reviews";
export const DATASET_VERSION = "v1";

export function loadSelections(): SpeciesSelections {
  const empty: SpeciesSelections = {
    datasetVersion: DATASET_VERSION,
    records: {},
  };
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved) as SpeciesSelections;
      if (parsed.datasetVersion === DATASET_VERSION && parsed.records)
        return parsed;
    }

    const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (legacy) {
      const oldRecords = JSON.parse(legacy) as {
        records?: Record<
          string,
          { status?: string; taxonId?: string; reviewedAt?: string }
        >;
      };
      for (const [reviewId, record] of Object.entries(
        oldRecords.records ?? {},
      )) {
        if (record.status === "confirmed" && record.taxonId) {
          empty.records[reviewId] = {
            taxonId: record.taxonId,
            selectedAt: record.reviewedAt ?? "",
          };
        }
      }
      if (Object.keys(empty.records).length)
        localStorage.setItem(STORAGE_KEY, JSON.stringify(empty));
    }
  } catch {
    return empty;
  }
  return empty;
}

export function saveSelections(selections: SpeciesSelections): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(selections));
}

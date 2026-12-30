/** Tests bird name normalization, candidate resolution, manual selection requirements, and scientific identity matching. */
import { describe, expect, it } from "vitest";
import {
  matchesScientificIdentity,
  normalizeBirdName,
  requiresManualChoice,
  resolveCandidate,
  taxonPageUrl,
} from "../src/catalog";
import type { BirdItem, Candidate } from "../src/types";

const candidate: Candidate = {
  taxonId: "t0098689",
  commonName: "白頭翁",
  scientificName: "Pycnonotus sinensis",
  rank: "Species",
  family: "Pycnonotidae",
  status: "accepted",
  sourceUrl: taxonPageUrl("t0098689"),
};

function item(candidates: Candidate[]): BirdItem {
  return {
    reviewId: "BIRD-1",
    originalName: "白頭翁",
    normalizedName: "白頭翁",
    totalCount: 2,
    routeCounts: {},
    candidates,
    candidateStatus:
      candidates.length > 1
        ? "multiple"
        : candidates.length
          ? "unique"
          : "not_found",
  };
}

describe("鳥種候選顯示", () => {
  it("單一候選直接解析，不要求手動選擇", () => {
    const bird = item([candidate]);
    expect(requiresManualChoice(bird)).toBe(false);
    expect(resolveCandidate(bird)).toEqual(candidate);
  });

  it("多個候選必須由使用者選取", () => {
    const second = {
      ...candidate,
      taxonId: "t0086192",
      scientificName: "Pycnonotus sinensis formosae",
    };
    const bird = item([candidate, second]);
    expect(requiresManualChoice(bird)).toBe(true);
    expect(resolveCandidate(bird)).toBeNull();
    expect(resolveCandidate(bird, second.taxonId)).toEqual(second);
  });

  it("TaiCOL 連結使用有效的語言路徑", () => {
    expect(taxonPageUrl("t0098689")).toBe(
      "https://taicol.tw/zh-hant/taxon/t0098689",
    );
  });

  it("媒體來源必須包含正確物種學名", () => {
    expect(
      matchesScientificIdentity(
        "Pomatorhinus musicus",
        "File:Pomatorhinus_musicus.ogg",
      ),
    ).toBe(true);
    expect(
      matchesScientificIdentity(
        "Pomatorhinus musicus",
        "Abrasive sounding bird debate",
      ),
    ).toBe(false);
  });

  it("匯出時以一致的正規化規則對應原始名稱", () => {
    expect(normalizeBirdName("台灣竹雞")).toBe("臺灣竹雞");
  });
});

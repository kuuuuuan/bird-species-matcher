/**
 * Tests unresolved, confirmed, missing-name, failed-query, and provenance
 * behavior independently of the bundled observation data.
 */
import { describe, it, expect } from "vitest";
import { catalogStats, reviewStatus, needsReview } from "../src/catalog";
import {
  candidateTable,
  observationTable,
  reviewTable,
  printHtml,
} from "../src/export";
import { FILTER_LABELS, filterOptions } from "../src/ecology";
import { imageChoice, audioChoice } from "../src/sources";
import type {
  BirdItem,
  Candidate,
  SpeciesSelections,
  MediaAsset,
} from "../src/types";
const c: Candidate = {
  taxonId: "t0001",
  scientificName: "Genus species",
  commonName: "測試鳥",
  rank: "Species",
  family: "Family",
  status: "accepted",
  sourceUrl: "https://taicol.tw/zh-hant/taxon/t0001",
};
const multiple: BirdItem = {
  reviewId: "multi",
  originalName: "多候選",
  normalizedName: "多候選",
  totalCount: 2,
  routeCounts: { C: 2 },
  candidates: [c, { ...c, taxonId: "t0002", scientificName: "Genus other" }],
  candidateStatus: "multiple",
};
const missing: BirdItem = {
  ...multiple,
  originalName: "無候選",
  normalizedName: "無候選",
  reviewId: "missing",
  candidates: [],
  candidateStatus: "not_found",
};
const failed: BirdItem = {
  ...missing,
  reviewId: "failed",
  originalName: "連線失敗",
  normalizedName: "連線失敗",
  candidateStatus: "fetch_failed",
};
const unique: BirdItem = {
  ...multiple,
  reviewId: "unique",
  originalName: "唯一",
  normalizedName: "唯一",
  candidates: [c],
  candidateStatus: "unique",
};
const items = [multiple, missing, failed, unique];
const blank: SpeciesSelections = { datasetVersion: "v1", records: {} };
const selected: SpeciesSelections = {
  ...blank,
  records: { multi: { taxonId: "t0002", selectedAt: "2026-12-30" } },
  manualNames: {
    missing: { scientificName: "Unverified species", enteredAt: "2026-12-30" },
  },
};
describe("Review scopes and missing data", () => {
  it("counts every name, deduplicates taxon IDs, distinguishes errors", () => {
    expect(catalogStats(items, blank)).toEqual({
      observed: 4,
      taxa: 2,
      unique: 1,
      pending: 1,
      confirmed: 0,
      not_found: 1,
      fetch_failed: 1,
    });
    expect(reviewStatus(multiple, selected)).toBe("confirmed");
    expect(needsReview(missing, selected)).toBe(true);
    expect(needsReview(failed, selected)).toBe(false);
  });
  it("preserves missing rows and separate manual names with no fabricated ID", () => {
    const all = candidateTable(items, selected);
    const get = (name: string, field: string) =>
      all.rows.find((r) => r[1] === name)?.[all.headers.indexOf(field)];
    expect(all.rows).toHaveLength(5);
    expect(all.rows.every((r) => r.length === all.headers.length)).toBe(true);
    expect(get("無候選", "審核狀態")).toBe("查無符合鳥種，請人工填寫學名");
    expect(get("無候選", "學名")).toBe("");
    expect(get("無候選", "TaiCOL Taxon ID")).toBe("");
    expect(get("無候選", "人工填寫學名")).toBe("Unverified species");
    expect(get("連線失敗", "審核狀態")).toBe("API 查詢失敗，需重新查詢");
    expect(candidateTable(items, blank, "pending").rows).toHaveLength(3);
    expect(candidateTable(items, selected, "pending").rows).toHaveLength(1);
    expect(candidateTable(items, selected, "ambiguous").rows).toHaveLength(2);
  });
  it("keeps raw observation and manual input separate", () => {
    const table = observationTable(
      [
        { 鳥種: "無候選", 樣線: "C" },
        { 鳥種: "連線失敗", 樣線: "C" },
      ],
      items,
      selected,
    );
    expect(table.rows[0][table.headers.indexOf("正確學名")]).toBe("");
    expect(table.rows[0][table.headers.indexOf("人工填寫學名")]).toBe(
      "Unverified species",
    );
    expect(table.rows[0][table.headers.indexOf("TaiCOL Taxon ID")]).toBe("");
    expect(table.rows[0][table.headers.indexOf("是否已審核")]).toBe("否");
    const html = printHtml(
      reviewTable(items, selected, "pending"),
      "測試 & 確認",
    );
    expect(html).toContain("測試 &amp; 確認");
    expect(html).toContain("Unverified species");
  });
  it("omits empty data from filter choices", () => {
    expect(filterOptions([c]).abundance).toEqual([]);
    expect(filterOptions([c]).endemic).toEqual([]);
    expect(filterOptions([c]).sound).toEqual([]);
  });
  it("labels abundance without a literature suffix", () => {
    expect(FILTER_LABELS.abundance).toBe("在臺常見程度");
  });
  it("identifies actual media source instead of assigning all media to Commons", () => {
    const asset: MediaAsset = {
      url: "https://example.org/photo.jpg",
      pageUrl: "https://www.inaturalist.org/photos/1",
      title: "test",
      artist: "test",
      license: "CC BY",
      licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
    };
    expect(imageChoice({ ...c, image: asset }).source.label).toBe(
      "iNaturalist",
    );
    expect(
      audioChoice({
        ...c,
        audio: { ...asset, pageUrl: "https://xeno-canto.org/1" },
      }).source.label,
    ).toBe("Xeno-canto");
  });
});

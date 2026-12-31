/** Validates the bundled observation dataset, candidate preservation, CSV exports, printable review sheets, and media license rules. */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  candidateTable,
  observationTable,
  printHtml,
  reviewTable,
  toCsv,
} from "../src/export";
import { endemicLabel, ecoGroup, filterValues } from "../src/ecology";
import { pickTaiEolAudio, extractEntries } from "../src/taieol";
import type { BirdItem, SpeciesSelections } from "../src/types";
const data = JSON.parse(
  readFileSync(new URL("../public/data/birds.json", import.meta.url), "utf8"),
) as { rows: Record<string, string>[]; items: BirdItem[] };
const blank: SpeciesSelections = { datasetVersion: "v1", records: {} };
describe("真實資料與候選審核", () => {
  it("原始695筆、50名、70候選、14個多候選全部保留", () => {
    expect(data.rows.length).toBe(695);
    expect(data.items.length).toBe(50);
    expect(data.items.flatMap((i) => i.candidates).length).toBe(70);
    expect(data.items.filter((i) => i.candidates.length > 1).length).toBe(14);
    expect(candidateTable(data.items, blank).rows.length).toBe(70);
    expect(candidateTable(data.items, blank, true).rows.length).toBe(34);
    expect(observationTable(data.rows, data.items, blank).rows.length).toBe(
      695,
    );
  });
  it("未選擇與已選擇都完整保留多候選", () => {
    const item = data.items.find((i) => i.originalName === "白頭翁")!,
      table = candidateTable([item], blank);
    expect(table.rows.every((r) => r[4] === "待人工確認")).toBe(true);
    const selected = {
      ...blank,
      records: {
        [item.reviewId]: {
          taxonId: item.candidates[0].taxonId,
          selectedAt: "2026-12-30",
        },
      },
    };
    const after = candidateTable([item], selected);
    expect(after.rows).toHaveLength(2);
    expect(after.rows.map((r) => r[4])).toEqual(["已人工確認", "其他候選"]);
  });
  it("BOM、CSV引號、公式注入防護與A4列印", () => {
    expect(toCsv({ headers: ["名稱"], rows: [['鳥"名'], ["=1+1"]] })).toBe(
      '\ufeff"名稱"\r\n"鳥""名"\r\n"\'=1+1"',
    );
    const html = printHtml(reviewTable(data.items, blank, true), "審核表");
    expect(html).toContain("A4 landscape");
    expect(html).toContain("□");
    expect(html).toContain("Pycnonotus sinensis formosae");
  });
  it("分類資料全部核對，特有亞種與特有種分開，別種不挪用棲地", () => {
    const all = data.items.flatMap((i) => i.candidates);
    expect(all.filter((c) => c.taxon?.nameId)).toHaveLength(70);
    expect(all.filter((c) => endemicLabel(c) === "臺灣特有種")).toHaveLength(6);
    expect(all.filter((c) => endemicLabel(c) === "臺灣特有亞種")).toHaveLength(
      15,
    );
    const other = all.find(
      (c) => c.scientificName === "Zosterops japonicus japonicus",
    )!;
    // Species-level references may enrich global traits, but must not supply a local habitat.
    expect(other.ecology).toBeDefined();
    expect(filterValues(other, "habitat")).toEqual(["未提供"]);
    expect(ecoGroup("鷹形目 · Accipitriformes", "Accipitridae")).toBe("猛禽");
  });
  it("TaiEOL僅接受相同taxonID、學名、可辨識音檔與授權", () => {
    const c = data.items[0].candidates[0];
    const entry = {
      taxonID: c.taxonId,
      scientificName: c.scientificName,
      permanentLink: "https://taieol.tw/example",
      associateMedia: [
        {
          url: "https://example.org/bird.mp3",
          licence: "https://creativecommons.org/licenses/by/4.0/",
          authors: "Example",
          citation: "Example citation",
        },
      ],
    };
    expect(pickTaiEolAudio(extractEntries({ data: [entry] }), c)?.license).toBe(
      "CC BY",
    );
    expect(
      pickTaiEolAudio([{ ...entry, taxonID: "wrong" }], c),
    ).toBeUndefined();
    expect(
      pickTaiEolAudio(
        [
          {
            ...entry,
            associateMedia: [
              {
                ...entry.associateMedia[0],
                licence: "https://creativecommons.org/licenses/by-nc/4.0/",
              },
            ],
          },
        ],
        c,
      ),
    ).toBeUndefined();
  });
});

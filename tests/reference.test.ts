/** Regression tests for source schemas, Taiwan code parsing, rank safety, source priority, XLSX reading and reports. */
import { describe, expect, it } from "vitest";
import { matchMoa, deriveMoaEcology } from "../src/moa";
import {
  matchReference,
  matchReferences,
  parseReferenceSheets,
  parseTaiwanStatus,
  referenceFields,
} from "../src/reference-traits";
import { mergeEcology } from "../src/merge-ecology";
import type { Candidate, TaxonProfile, FieldProvenance } from "../src/types";
import type { ReferenceResult } from "../src/reference-traits";
const taxon = (
  name: string,
  synonyms = "",
  parentSynonyms = "",
): TaxonProfile => ({
  nameId: 1,
  officialName: "中白鷺",
  alternativeNames: "",
  synonyms,
  speciesScientificName: name,
  speciesSynonyms: parentSynonyms,
  taxonomy: { Species: name },
  endemic: null,
  nativeType: null,
  inTaiwan: true,
  protected: null,
  redlist: null,
  iucn: null,
  environments: [],
  updatedAt: "",
  source: "",
});

// Build a minimal candidate fixture for identity and provenance assertions.
const candidate = (
  scientificName: string,
  rank = "Species",
  t = taxon(scientificName),
): Candidate => ({
  taxonId: scientificName,
  commonName: "中白鷺",
  scientificName,
  rank,
  family: "",
  status: "accepted",
  sourceUrl: "",
  taxon: t,
});

// Verify rank-safe identity matching and field-source priority.
describe("Identity and provenance", () => {
  it("accepts same-rank synonym and validated species-level alias", () => {
    const c = candidate(
      "Ardea intermedia",
      "Species",
      taxon("Ardea intermedia", "Egretta intermedia"),
    );
    const row = { id: "178", name: "中白鷺", scientific: "Egretta intermedia" };
    expect(matchMoa(c, [row]).match?.scope).toBe("synonym");
    const sub = candidate(
      "Ardea intermedia intermedia",
      "Subspecies",
      taxon("Ardea intermedia", "", "Egretta intermedia"),
    );
    expect(matchMoa(sub, [row]).match?.scope).toBe("species_reference");
    expect(matchMoa(sub, [{ ...row, name: "大白鷺" }]).match).toBeUndefined();
  });
  it("does not transfer historical broadly named global species", () => {
    const c = candidate(
      "Ardea coromanda",
      "Species",
      taxon("Ardea coromanda", "Bubulcus ibis coromandus"),
    );
    expect(
      matchMoa(c, [{ id: "8", name: "中白鷺", scientific: "Bubulcus ibis" }])
        .match?.scope,
    ).toBe("historical_reference");
    expect(
      matchReference(
        "avonet",
        [
          {
            scientific: "Bubulcus ibis",
            raw: { "Trophic.Niche": "invertivore" },
          },
        ],
        c,
      ).status,
    ).toBe("no_match");
  });
  it("keeps source scope and Taiwan preference over MOA/global", () => {
    const source: FieldProvenance = {
      sourceName: "TWBF fixture",
      sourceUrl: "https://example.org",
      sourceScientificName: "Ardea intermedia",
      scope: "species",
      method: "reference_dataset",
      retrievedAt: "",
    };
    const moa = deriveMoaEcology(
      {
        id: "1",
        name: "中白鷺",
        scientific: "Ardea intermedia",
        sections: {
          morphology: "長尾",
          habitat: "棲息森林，以昆蟲為食。",
          residency: "台灣為常見留鳥。",
          source: "",
        },
        audioCredit: "",
        recordings: [],
        hasAudio: false,
        retrievedAt: "",
      },
      "exact",
    );
    const twbf: ReferenceResult = {
      scientificName: "Ardea intermedia",
      status: "matched",
      reason: "test",
      source,
      fields: {
        residency: ["冬候鳥"],
        abundance: ["普遍"],
        seasonalStatus: ["冬候鳥 · 普遍"],
      },
    };
    const elton: ReferenceResult = {
      ...twbf,
      source: { ...source, sourceName: "Elton fixture" },
      fields: { diet: ["魚類（100%）"], foragingStrata: ["水下（100%）"] },
    };
    const merged = mergeEcology(moa, { twbf, elton })!;
    expect(merged.residency).toEqual(["冬候鳥"]);
    expect(merged.diet).toEqual(["昆蟲"]);
    expect(merged.fieldSources?.residency?.sourceName).toBe("TWBF fixture");
    expect(merged.fieldSources?.diet?.sourceName).toContain("農業部");
    expect(merged.fieldSources?.foragingStrata?.sourceName).toBe(
      "Elton fixture",
    );
    expect(merged.description).not.toContain("留鳥");
    const vagrant = mergeEcology(moa, {
      twbf: {
        ...twbf,
        source: { ...source, raw: "迷" },
        fields: { residency: ["迷鳥"], seasonalStatus: ["迷鳥"] },
      },
    })!;
    expect(vagrant.residency).toEqual(["迷鳥"]);
    expect(vagrant.abundance).toEqual([]);
  });
  it("rejects a shared historical alias assigned to two current species", () => {
    const a = candidate(
        "Example one",
        "Species",
        taxon("Example one", "Example old"),
      ),
      b = candidate(
        "Example two",
        "Species",
        taxon("Example two", "Example old"),
      );
    const x = matchReferences(
      "avonet",
      [{ scientific: "Example old", raw: { "Trophic.Niche": "invertivore" } }],
      [a, b],
    );
    expect(x[a.taxonId].status).toBe("ambiguous");
    expect(x[b.taxonId].fields).toBeUndefined();
  });
});

// Verify parsing behavior across reference formats and Taiwan status codes.
describe("Dataset parsing", () => {
  it("maintains seasonal status pairs and qualifiers", () => {
    const a = parseTaiwanStatus("夏、稀/冬、普");
    expect(a.seasonalStatus).toEqual(["夏候鳥 · 稀有", "冬候鳥 · 普遍"]);
    expect(a.residency).toEqual(["夏候鳥", "冬候鳥"]);
    expect(
      parseTaiwanStatus("留、普(orii)/過、稀", "orientalis").seasonalStatus,
    ).toEqual(["過境鳥 · 稀有"]);
    expect(parseTaiwanStatus("迷/無/?").abundance).toEqual([]);
    expect(parseTaiwanStatus("冬、未知").unparsed).toEqual(["冬、未知"]);
  });
  it("reads the published column layout, ignores other geographic regions and invalid rows", () => {
    const r = parseReferenceSheets("twbf", [
      {
        name: "名錄",
        rows: [
          [
            "編號",
            "中文名",
            "學名",
            "亞種小名",
            "臺灣地區遷徙屬性",
            "金門地區遷徙屬性",
          ],
          [
            "302",
            "中白鷺",
            "Ardea intermedia",
            "無亞種分化",
            "夏、稀/冬、普",
            "留、普",
          ],
          ["C1", "科", "Ardeidae", "", "", ""],
        ],
      },
    ]);
    expect(r).toHaveLength(1);
    expect(
      referenceFields("twbf", r[0], candidate("Ardea intermedia")).residency,
    ).toEqual(["夏候鳥", "冬候鳥"]);
  });
  it("reads real Elton hyphenated column names and AVONET eBird columns", () => {
    const c = candidate("Ardea intermedia");
    const e = parseReferenceSheets("elton", [
      {
        name: "BirdFuncDat.txt",
        rows: [
          [
            "Scientific",
            "Diet-Inv",
            "ForStrat-ground",
            "Diet-Vfish",
            "Diet-Certainty",
          ],
          ["Ardea intermedia", "30", "80", "70", "A"],
        ],
      },
    ]);
    expect(referenceFields("elton", e[0], c).diet).toEqual([
      "魚類（70%）",
      "無脊椎動物（30%）",
    ]);
    const a = parseReferenceSheets("avonet", [
      {
        name: "AVONET1_BirdLife",
        rows: [
          ["Species2", "Trophic.Niche"],
          ["Example fake", "frugivore"],
        ],
      },
      {
        name: "AVONET2_eBird",
        rows: [
          ["Species2", "Trophic.Niche", "Primary.Lifestyle", "Mass"],
          ["Ardea intermedia", "aquatic predator", "terrestrial", "400"],
        ],
      },
    ]);
    expect(a).toHaveLength(1);
    expect(referenceFields("avonet", a[0], c).lifestyle).toEqual([
      "地面活動型",
    ]);
  });
});

import { readFileSync } from "node:fs";
import { readWorkbook } from "../scripts/reference-files";
it("reads real XLSX container with inline strings, sparse cells and numeric code (synthetic fixture)", () => {
  const sheets = readWorkbook(
    readFileSync(
      new URL("./fixtures/synthetic-checklist.xlsx", import.meta.url),
    ),
  );
  expect(sheets[0].name).toBe("SYNTHETIC_test");
  const rows = parseReferenceSheets("twbf", sheets);
  expect(rows[0].scientific).toBe("Example testus");
  expect(rows[0].raw.Taiwan).toBe("夏、稀/冬、普");
});

it("selects the actual 2026 master sheet and reads the full annotated header exactly once", () => {
  const header = [
    "編碼",
    "中文名",
    "學名",
    "亞種小名",
    "臺灣地區遷徙屬性\r\n（蘭嶼：蘭、綠島：綠、\r\n龜山島：龜、本島局部地區：局）",
    "金門地區遷徙屬性",
    "",
    "",
  ];
  const rows = [
    header,
    ["1", "中白鷺", "Ardea intermedia", "無亞種分化", "夏、稀/冬、普", "迷"],
    ["附錄", "中白鷺", "Ardea intermedia", "", "迷", "迷"],
  ];
  const result = parseReferenceSheets("twbf", [
    { name: "臺灣地區名錄", rows },
    { name: "2026名錄正表", rows },
    { name: "2026名錄附錄一", rows },
  ]);
  expect(result).toHaveLength(1);
  expect(result[0].raw.Taiwan).toBe("夏、稀/冬、普");
  expect(Object.keys(result[0].raw)).not.toContain("");
});
it("decodes actual 2026 island abbreviations without dropping geographic scope", () => {
  expect(parseTaiwanStatus("留、綠龜普/冬、稀").seasonalStatus).toEqual([
    "留鳥 · 綠島、龜山島普遍",
    "冬候鳥 · 稀有",
  ]);
  expect(parseTaiwanStatus("留、蘭綠龜普/過、稀").abundance).toEqual([
    "蘭嶼、綠島、龜山島普遍",
    "稀有",
  ]);
  expect(parseTaiwanStatus("蘭迷").residency).toEqual(["蘭嶼迷鳥"]);
  expect(parseTaiwanStatus("歷史紀錄").seasonalStatus).toEqual([
    "歷史紀錄（不代表現今分布）",
  ]);
  expect(parseTaiwanStatus("歷史紀錄").abundance).toEqual([]);
});
it("labels an uncertain subspecies as a species reference, not subspecies confirmation", () => {
  const c = candidate(
    "Ardea intermedia intermedia",
    "Subspecies",
    taxon("Ardea intermedia"),
  );
  const r = matchReference(
    "twbf",
    [
      {
        scientific: "Ardea intermedia",
        chinese: "中白鷺",
        subspecies: "intermedia(?)",
        raw: { Taiwan: "冬、普" },
      },
    ],
    c,
  );
  expect(r.status).toBe("matched");
  expect(r.source?.scope).toContain("亞種在名錄標示為不確定");
  expect(r.reason).toContain("(?)");
});

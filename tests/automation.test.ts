/** Tests MOA HTML parsing, scientific name matching, TBIA response validation, and media license handling. */
import { describe, expect, it } from "vitest";
import {
  matchMoa,
  parseMoaIndex,
  parseMoaPage,
  deriveMoaEcology,
} from "../src/moa";
import {
  parseTbiaPage,
  normalizeTbia,
  tbiaAsset,
  tbiaQuery,
} from "../src/tbia";
import type { Candidate } from "../src/types";
const c: Candidate = {
  taxonId: "t1234567",
  commonName: "測試鳥",
  scientificName: "Example testus",
  rank: "Species",
  family: "",
  status: "accepted",
  sourceUrl: "",
};
const e = { id: "1", name: "測試鳥", scientific: "Example testus" };
describe("農業部爬蟲", () => {
  it("索引、結構化欄位、規則摘要、來源欄位", () => {
    const list =
      '<a class="title" href="theme_data.php?theme=bird_illustration&amp;id=1" title="測試鳥">測試鳥<span>Example testus</span></a>';
    expect(parseMoaIndex(list)).toEqual([e]);
    const html =
      '<td id="tdA0">Example testus</td><td id="tdA5" data-src="test">XC123</td><dt>形態特徵</dt><dd>長尾，喙粗厚。</dd><dt>棲地與習性</dt><dd>棲息森林，海拔 500–1200 公尺。以昆蟲為食。成群活動。</dd><dt>遷留型態</dt><dd>台灣為常見留鳥。</dd>';
    const page = parseMoaPage(html, e),
      p = deriveMoaEcology(page, "exact");
    expect(p.habitat).toContain("森林與山區");
    expect(p.diet).toContain("昆蟲");
    expect(p.elevation).toContain("500–1200 公尺");
    expect(p.abundance).toEqual(["常見"]);
    expect(p.residency).toEqual(["留鳥"]);
    expect(p.soundLinks[0].url).toBe("https://xeno-canto.org/123");
    expect(deriveMoaEcology(page, "species_reference").abundance).toEqual([]);
    expect(() =>
      parseMoaPage(html.replace("Example testus", "Example another"), e),
    ).toThrow();
  });

  it("不同學名同中文不自動認定", () => {
    // Different scientific names must not be merged.
    expect(
      matchMoa({ ...c, scientificName: "Example another" }, [e]).match,
    ).toBeUndefined();

    // Exact scientific and Chinese-name match.
    expect(matchMoa(c, [e]).match?.scope).toBe("exact");

    // Conflicting Chinese names must not be merged.
    expect(matchMoa(c, [{ ...e, name: "另一鳥" }]).match).toBeUndefined();

    // Multiple matching profiles require further review.
    expect(matchMoa(c, [e, { ...e, id: "2" }]).match).toBeUndefined();

    // Subspecies can use a labelled species-level reference.
    expect(
      matchMoa(
        {
          ...c,
          rank: "Subspecies",
          scientificName: "Example testus formosae",
        },
        [e],
      ).match?.scope,
    ).toBe("species_reference");
  });
});
describe("TBIA V2（文件格式的模擬資料，非實際 API 回傳）", () => {
  const row = {
    taxonID: c.taxonId,
    scientificName: c.scientificName,
    associatedMedia:
      "https://example.org/photo.jpg|https://example.org/song.mp3",
    mediaLicense: "CC BY 4.0|CC0",
    partnerName: "測試單位",
    references: "https://example.org/record",
    tbiaID: "id",
    recordedBy: "觀測者",
  };
  it("精確 Taxon ID、學名、分頁與授權", () => {
    const data = parseTbiaPage({
      status: { code: 200 },
      links: { next: null },
      data: [row],
    });
    const audio = normalizeTbia(data.data, c, "audio"),
      image = normalizeTbia(data.data, c, "image");
    expect(audio).toHaveLength(1);
    expect(tbiaAsset(audio, "audio")?.url).toBe("https://example.org/song.mp3");
    expect(image[0].embeddable).toBe(false);
    expect(tbiaAsset(image, "image")).toBeUndefined();
    expect(
      normalizeTbia([{ ...row, taxonID: "wrong" }], c, "audio"),
    ).toHaveLength(0);
    expect(
      normalizeTbia(
        [{ ...row, scientificName: "Example another" }],
        c,
        "audio",
      ),
    ).toHaveLength(0);
    expect(
      normalizeTbia([{ ...row, mediaLicense: "CC0" }], c, "audio")[0]
        .embeddable,
    ).toBe(false);
    expect(tbiaQuery(c.taxonId, "audio")).toContain(
      "hasMedia=true&mediaType=audio",
    );
  });
  it("HTTP/API結構錯誤不是零筆；禁止外站分頁", () => {
    expect(() =>
      parseTbiaPage({ status: { code: 500 }, data: [], links: { next: null } }),
    ).toThrow();
    expect(() =>
      parseTbiaPage({
        status: { code: 200 },
        data: [],
        links: { next: "https://example.org" },
      }),
    ).toThrow();
  });
});

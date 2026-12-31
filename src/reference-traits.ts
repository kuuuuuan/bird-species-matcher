/** Parses Taiwanese checklist codes and global trait datasets into auditable, rank-aware field values. */
import { matchIdentity, scientificKey, speciesName } from "./identity";
import type { Candidate, EcologyField, FieldProvenance } from "./types";
export type ReferenceSource = "twbf" | "avonet" | "elton";
export interface ReferenceRow {
  scientific: string;
  chinese?: string;
  subspecies?: string;
  raw: Record<string, string>;
}
export interface ReferenceResult {
  scientificName: string;
  status: "matched" | "no_match" | "ambiguous" | "no_data";
  reason: string;
  source?: FieldProvenance;
  fields?: Partial<Record<EcologyField, string[]>>;
  raw?: Record<string, string>;
}
export const SOURCE_INFO = {
  twbf: {
    name: "2026 年臺灣鳥類名錄（0820 修正版）",
    url: "https://www.bird.org.tw/download/5698",
    citation: "林文隆等（2026）。2026年臺灣鳥類名錄。中華民國野鳥學會。",
  },
  avonet: {
    name: "AVONET（eBird 分類版本）",
    url: "https://doi.org/10.6084/m9.figshare.16586228",
    citation: "Tobias et al. (2022), Ecology Letters, doi:10.1111/ele.13898",
  },
  elton: {
    name: "EltonTraits 1.0",
    url: "https://esapubs.org/archive/ecol/E095/178/",
    citation: "Wilman et al. (2014), Ecology, doi:10.1890/13-1917.1",
  },
} as const;

// Normalize source names before comparing headers and worksheet labels.
const norm = (s: string) =>
  s.normalize("NFKC").replace(/臺/g, "台").replace(/\s+/g, "").trim();
// The official 2026 workbook appends a parenthesized legend to its Taiwan column.
const isTaiwanHeader = (h: string) =>
  /^(?:台灣|台灣地區|台灣地區遷[徙移]屬性)(?:\([^)]*\))?$/.test(h);
const uniq = (a: string[]) => [...new Set(a.filter(Boolean))];
const value = (x?: string) => x?.trim() ?? "";
const valid = (x?: string) =>
  !!value(x) && !/^(?:NA|N\/A|NaN|null|unknown|\?|-)$/i.test(value(x));
export const RESIDENCY: Record<string, string> = {
  留: "留鳥",
  冬: "冬候鳥",
  夏: "夏候鳥",
  過: "過境鳥",
  海: "海鳥",
  海鳥: "海鳥",
  迷: "迷鳥",
  引進種: "引進種",
  外來種: "引進種",
};
export const ABUNDANCE: Record<string, string> = {
  普: "普遍",
  不普: "不普遍",
  稀: "稀有",
  局普: "局部普遍",
  局不普: "局部不普遍",
  局稀: "局部稀有",
  蘭嶼普: "蘭嶼普遍",
  蘭嶼不普: "蘭嶼不普遍",
  蘭嶼稀: "蘭嶼稀有",
  綠島普: "綠島普遍",
  綠島不普: "綠島不普遍",
  綠島稀: "綠島稀有",
  龜山島普: "龜山島普遍",
  龜山島不普: "龜山島不普遍",
  龜山島稀: "龜山島稀有",
  離島普: "離島普遍",
  離島不普: "離島不普遍",
  離島稀: "離島稀有",
};

// TWBF 2026 abbreviates island qualifiers; retain the locality in the parsed label.
const regions: Record<string, string> = {
  蘭: "蘭嶼",
  綠: "綠島",
  龜: "龜山島",
  局: "局部",
};
function decodeStatusToken(
  token: string,
  map: Record<string, string>,
): string | undefined {
  if (map[token]) return map[token];
  const match = token.match(/^([蘭綠龜局]+)(.+)$/);
  if (!match || !map[match[2]]) return;
  return [...match[1]].map((k) => regions[k]).join("、") + map[match[2]];
}
export function parseTaiwanStatus(raw: string, subspecies?: string) {
  const residency: string[] = [],
    abundance: string[] = [],
    seasonalStatus: string[] = [],
    unparsed: string[] = [];
  const clean = norm(raw);
  for (const segment of clean.split(/[\/／;；]/).filter(Boolean)) {
    const qualifier = segment.match(/\(([^)]+)\)/)?.[1] ?? "";
    if (
      qualifier &&
      subspecies &&
      /^[a-z]+(?:,|$)/.test(qualifier) &&
      !qualifier.split(",").includes(subspecies)
    )
      continue;
    const tokens = segment
      .replace(/\([^)]*\)/g, "")
      .split(/[、,]/)
      .filter(Boolean);
    if (tokens.some((t) => t === "無" || t === "?" || t === "-")) {
      unparsed.push(segment);
      continue;
    }
    if (tokens.length === 1 && tokens[0] === "歷史紀錄") {
      seasonalStatus.push("歷史紀錄（不代表現今分布）");
      continue;
    }
    const res = tokens.flatMap((t) => decodeStatusToken(t, RESIDENCY) ?? []);
    const ab = tokens.flatMap((t) => decodeStatusToken(t, ABUNDANCE) ?? []);
    const unknown = tokens.filter(
      (t) =>
        !decodeStatusToken(t, RESIDENCY) && !decodeStatusToken(t, ABUNDANCE),
    );
    if (unknown.length) unparsed.push(segment);
    residency.push(...res);
    abundance.push(...ab);
    if (res.length || ab.length)
      seasonalStatus.push(
        [...res, ...ab].join(" · ") +
          (qualifier ? "（" + qualifier + "）" : "") +
          (unknown.length ? "（原碼：" + segment + "）" : ""),
      );
  }
  return {
    residency: uniq(residency),
    abundance: uniq(abundance),
    seasonalStatus: uniq(seasonalStatus),
    unparsed,
  };
}
export function parseReferenceSheets(
  source: ReferenceSource,
  sheets: { name: string; rows: string[][] }[],
): ReferenceRow[] {
  let tables = sheets;
  if (source === "twbf") {
    const main = sheets.filter((s) => norm(s.name) === "2026名錄正表");
    // Prefer the complete master table; regional tabs repeat taxa and omit subspecies.
    if (main.length) tables = main;
    else if (sheets.length > 1) {
      const master = sheets.filter(
        (s) =>
          !/(?:附錄|變動|地區名錄|東沙島名錄|english)/i.test(norm(s.name)) &&
          s.rows.some((r) => {
            const h = r.map(norm);
            return (
              h.includes("學名") &&
              h.includes("亞種小名") &&
              h.some(isTaiwanHeader)
            );
          }),
      );
      if (master.length !== 1)
        throw Error("找不到唯一正式中文總表（2026名錄正表）；請使用完整名錄");
      tables = master;
    }
  }
  if (source === "avonet" && sheets.length > 1)
    tables = sheets.filter((s) => /^AVONET2[_ ]eBird$/i.test(s.name));
  const out: ReferenceRow[] = [];
  for (const sheet of tables) {
    const rows = sheet.rows;
    const headerAt = rows.findIndex((r) => {
      const h = r.map((v) =>
        source === "elton" ? norm(v).replace(/-/g, ".") : norm(v),
      );
      return source === "twbf"
        ? h.includes("學名") && h.some(isTaiwanHeader)
        : source === "avonet"
          ? h.includes("Species2") && h.includes("Trophic.Niche")
          : h.includes("Scientific") &&
            h.includes("Diet.Inv") &&
            h.includes("ForStrat.ground");
    });
    if (headerAt < 0) continue;
    const header = rows[headerAt].map((v) =>
      source === "elton" ? norm(v).replace(/-/g, ".") : norm(v),
    );
    for (const cells of rows.slice(headerAt + 1)) {
      const raw = Object.fromEntries(
        header.flatMap((h, i) => (h ? [[h, value(cells[i])]] : [])),
      );
      const scientific = scientificKey(
        raw[
          source === "twbf"
            ? "學名"
            : source === "avonet"
              ? "Species2"
              : "Scientific"
        ] ?? "",
      );
      if (!scientific || scientific.split(" ").length !== 2) continue;
      if (source === "twbf") {
        const code = header.find((h) => h === "編碼" || h === "編號");
        if (code && !/^\d+$/.test(raw[code])) continue;
        const col = header.find(isTaiwanHeader)!;
        out.push({
          scientific,
          chinese: raw["中文名"] || raw["中文名稱"],
          subspecies: raw["亞種小名"],
          raw: { ...raw, Taiwan: raw[col] },
        });
      } else out.push({ scientific, raw });
    }
  }
  if (!out.length)
    throw Error(
      "找不到 " + source + " 的正式欄位；請確認下載正確資料版本／工作表",
    );
  return out;
}
const tr = (v: string, map: Record<string, string>) =>
  valid(v) ? [map[v.toLowerCase()] ?? v] : [];
const trophic: Record<string, string> = {
  frugivore: "食果性",
  granivore: "食種子性",
  nectarivore: "食花蜜性",
  "terrestrial herbivore": "陸域植物食性",
  "aquatic herbivore": "水域植物食性",
  invertivore: "無脊椎動物食性",
  vertivore: "脊椎動物食性",
  "aquatic predator": "水生獵物捕食性",
  scavenger: "食腐性",
  omnivore: "雜食性",
};
const lifestyle: Record<string, string> = {
  aerial: "空中活動型",
  insessorial: "棲停型",
  terrestrial: "地面活動型",
  aquatic: "水域活動型",
  generalist: "多樣活動型",
};
const habitats: Record<string, string> = {
  forest: "森林",
  woodland: "疏林",
  shrubland: "灌叢",
  grassland: "草原",
  wetland: "濕地",
  marine: "海洋",
  desert: "沙漠",
  rock: "岩石環境",
};
const diet: Record<string, string> = {
  "Diet.Inv": "無脊椎動物",
  "Diet.Vend": "恆溫脊椎動物",
  "Diet.Vect": "變溫脊椎動物",
  "Diet.Vfish": "魚類",
  "Diet.Vunk": "未細分脊椎動物",
  "Diet.Scav": "腐肉",
  "Diet.Fruit": "果實",
  "Diet.Nect": "花蜜／花粉",
  "Diet.Seed": "種子／堅果",
  "Diet.PlantO": "其他植物組織",
};
const strata: Record<string, string> = {
  "ForStrat.watbelowsurf": "水下",
  "ForStrat.wataroundsurf": "水面附近",
  "ForStrat.ground": "地面",
  "ForStrat.understory": "林下",
  "ForStrat.midhigh": "中高層",
  "ForStrat.canopy": "林冠",
  "ForStrat.aerial": "空中",
};
const percentages = (
  raw: Record<string, string>,
  map: Record<string, string>,
) =>
  Object.entries(map)
    .filter(
      ([k]) => valid(raw[k]) && Number(raw[k]) > 0 && Number(raw[k]) <= 100,
    )
    .sort(([a], [b]) => Number(raw[b]) - Number(raw[a]))
    .map(([k, label]) => label + "（" + Number(raw[k]) + "%）");
export function referenceFields(
  source: ReferenceSource,
  row: ReferenceRow,
  c: Candidate,
): Partial<Record<EcologyField, string[]>> {
  const r = row.raw;
  if (source === "twbf") {
    const sub =
      c.rank === "Subspecies"
        ? scientificKey(c.scientificName).split(" ")[2]
        : undefined;
    const p = parseTaiwanStatus(r.Taiwan ?? "", sub);
    return {
      residency: p.residency,
      abundance: p.abundance,
      seasonalStatus: p.seasonalStatus,
    };
  }
  if (source === "avonet") {
    const measurements = Object.entries({
      Mass: "體重 (g)",
      "Beak.Length_Culmen": "喙長 (mm)",
      "Beak.Length_Nares": "鼻孔至喙尖 (mm)",
      "Beak.Width": "喙寬 (mm)",
      "Beak.Depth": "喙深 (mm)",
      "Wing.Length": "翼長 (mm)",
      "Tail.Length": "尾長 (mm)",
      "Tarsus.Length": "跗蹠長 (mm)",
      "Hand-Wing.Index": "手翼指數",
    })
      .filter(
        ([k]) =>
          valid(r[k]) && Number.isFinite(Number(r[k])) && Number(r[k]) > 0,
      )
      .map(([k, label]) => label + "：" + r[k]);
    return {
      globalHabitat: tr(r.Habitat, habitats),
      lifestyle: tr(r["Primary.Lifestyle"], lifestyle),
      trophicNiche: tr(r["Trophic.Niche"], trophic),
      trophicLevel: tr(r["Trophic.Level"], {
        herbivore: "草食",
        carnivore: "肉食",
        omnivore: "雜食",
      }),
      measurements,
    };
  }
  return {
    diet: percentages(r, diet),
    foragingStrata: percentages(r, strata),
    measurements:
      valid(r["BodyMass.Value"]) && Number(r["BodyMass.Value"]) > 0
        ? ["體重 (g)：" + r["BodyMass.Value"]]
        : [],
  };
}
export function matchReference(
  source: ReferenceSource,
  rows: ReferenceRow[],
  c: Candidate,
): ReferenceResult {
  const base = { scientificName: c.scientificName };
  const matches = rows
    .flatMap((row) => {
      // Source species may only match an explicit accepted binomial or a same-rank alias.
      const speciesCandidate = {
        ...c,
        scientificName: speciesName(c),
        rank: "Species",
        taxon: c.taxon
          ? {
              ...c.taxon,
              synonyms:
                c.rank === "Species"
                  ? c.taxon.synonyms
                  : (c.taxon.speciesSynonyms ?? ""),
            }
          : undefined,
      };
      const hit = matchIdentity(
        speciesCandidate,
        row.scientific,
        source === "twbf" ? row.chinese : undefined,
      );
      if (!hit) return [];
      if (source === "twbf" && c.rank === "Subspecies" && row.subspecies) {
        const sub = scientificKey(c.scientificName).split(" ")[2];
        const explicit: string[] = row.subspecies.match(/[a-z][a-z-]+/g) ?? [];
        if (explicit.length && !explicit.includes(sub)) return [];
      }
      return [{ row, hit }];
    })
    .sort((a, b) => b.hit.score - a.hit.score);
  const best = matches[0];
  if (!best)
    return { ...base, status: "no_match", reason: "無可信的物種層級學名匹配" };
  if (matches.filter((x) => x.hit.score === best.hit.score).length !== 1)
    return { ...base, status: "ambiguous", reason: "多筆同等可信資料，未套用" };
  const fields = referenceFields(source, best.row, c);
  const info = SOURCE_INFO[source];
  const sub =
    c.rank === "Subspecies"
      ? scientificKey(c.scientificName).split(" ")[2]
      : undefined;
  const uncertainSub =
    source === "twbf" &&
    sub &&
    best.row.subspecies
      ?.normalize("NFKC")
      .split(/[,、;；]/)
      .some((t) => t.trim() === sub + "(?)");
  const scope =
    source === "twbf"
      ? c.rank === "Subspecies"
        ? uncertainSub
          ? "臺灣名錄種級（該亞種在名錄標示為不確定；不可視為已確認亞種）"
          : "臺灣名錄種級（亞種適用性參考；按名錄原碼）"
        : "臺灣地區種級名錄"
      : source === "elton"
        ? "全球種級文獻估計（相對食性／覓食重要程度，非臺灣亞種實測比例）"
        : "全球種級參考（非臺灣亞種獨立數據）";
  return {
    ...base,
    status: Object.values(fields).some((v) => v.length) ? "matched" : "no_data",
    reason:
      best.hit.reason +
      (uncertainSub ? "；名錄亞種標示 (?)，僅提供種級資料" : ""),
    fields,
    source: {
      sourceName: info.name,
      sourceUrl: info.url,
      sourceScientificName: best.row.scientific,
      scope,
      method: "reference_dataset",
      retrievedAt: new Date().toISOString(),
      raw: source === "twbf" ? best.row.raw.Taiwan : undefined,
      citation: info.citation,
    },
    raw: best.row.raw,
  };
}

// Avoid assigning an older reference taxon to two different currently accepted species.
export function matchReferences(
  source: ReferenceSource,
  rows: ReferenceRow[],
  candidates: Candidate[],
): Record<string, ReferenceResult> {
  const records = Object.fromEntries(
    candidates.map((c) => [c.taxonId, matchReference(source, rows, c)]),
  );
  const groups = new Map<string, Set<string>>();
  for (const c of candidates) {
    const result = records[c.taxonId],
      key = result.source?.sourceScientificName;
    if (result.status !== "matched" || !key) continue;
    if (!groups.has(key)) groups.set(key, new Set());
    groups.get(key)!.add(speciesName(c));
  }
  for (const c of candidates) {
    const result = records[c.taxonId],
      key = result.source?.sourceScientificName;
    if (key && (groups.get(key)?.size ?? 0) > 1)
      records[c.taxonId] = {
        ...result,
        status: "ambiguous",
        fields: undefined,
        reason: "同一來源學名指向多個現行物種，保留待核對",
      };
  }
  return records;
}

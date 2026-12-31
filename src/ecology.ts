/**
 * Defines educational bird ecological groups, habitat categories,
 * endemic and native status labels, and filtering rules
 * for taxonomic and ecological attributes.
 */
import type { Candidate } from "./types";
import { mediaProvider } from "./sources";

export const HABITAT_GROUPS: Record<string, string[]> = {
  水域與濕地: [
    "河口與泥灘地",
    "淺水區、水田與魚塭",
    "湖泊、沼澤與溪流",
    "海岸與外海",
  ],
  陸域: ["草生地與農耕地", "聚落與公園綠地", "森林與山區"],
};
export const ECO_GROUPS = [
  "游禽",
  "涉禽",
  "陸禽",
  "猛禽",
  "攀禽",
  "鳴禽",
  "其他／未歸類",
];

// Map taxonomic groups to the site's educational ecological categories.
export function ecoGroup(order: string, family: string): string {
  if (/Passeriformes/.test(order)) return "鳴禽";
  if (/Accipitriformes|Falconiformes|Strigiformes/.test(order)) return "猛禽";
  if (/Galliformes/.test(order)) return "陸禽";
  if (/Piciformes/.test(order) || /Alcedinidae/.test(family)) return "攀禽";
  if (
    /Ardeidae|Threskiornithidae|Scolopacidae|Charadriidae|Recurvirostridae|Gruidae/.test(
      family,
    )
  )
    return "涉禽";
  if (
    /Anseriformes|Podicipediformes|Gaviiformes|Procellariiformes|Sphenisciformes/.test(
      order,
    ) ||
    /Laridae/.test(family)
  )
    return "游禽";
  return "其他／未歸類";
}
export function endemicLabel(c: Candidate): string {
  if (c.taxon?.endemic === true)
    return c.rank === "Subspecies"
      ? "臺灣特有亞種"
      : c.rank === "Species"
        ? "臺灣特有種"
        : "臺灣特有分類群";
  return c.taxon?.endemic === false ? "非特有" : "未提供";
}
export function nativeLabel(c: Candidate): string {
  const v = c.taxon?.nativeType;
  return (
    (
      {
        native: "原生",
        invasive: "入侵",
        naturalized: "歸化",
        alien: "外來",
        uncertain: "不確定",
      } as Record<string, string>
    )[v ?? ""] ??
    (v || "未提供")
  );
}
export function rankLabel(rank: string): string {
  return (
    (
      {
        Species: "種",
        Subspecies: "亞種",
        Genus: "屬",
        Family: "科",
      } as Record<string, string>
    )[rank] ?? rank
  );
}

// Combine the readable trait fields used by the "other traits" filter.
export function allTraits(c: Candidate): string[] {
  return [
    ...(c.ecology?.features ?? []),
    ...(c.ecology?.diet ?? []).map((v) => v.replace(/（[^）]+）$/, "")),
    ...(c.ecology?.behavior ?? []),
    ...(c.ecology?.elevation ?? []),
    ...(c.ecology?.foragingStrata ?? []).map((v) =>
      v.replace(/（[^）]+）$/, ""),
    ),
    ...(c.taxon?.environments ?? []),
  ];
}
export type FilterKey =
  | "habitat"
  | "group"
  | "endemic"
  | "abundance"
  | "residency"
  | "origin"
  | "family"
  | "order"
  | "protected"
  | "trait"
  | "sound"
  | "rank"
  | "lifestyle"
  | "trophicNiche"
  | "trophicLevel"
  | "globalHabitat"
  | "foragingStrata"
  | "source"
  | "redlist"
  | "iucn";
export const FILTER_LABELS: Record<FilterKey, string> = {
  habitat: "棲地",
  lifestyle: "主要生活型態",
  origin: "原生性",
  endemic: "特有性",
  abundance: "在臺常見程度",
  residency: "遷留型態",
  group: "六大生態類群",
  trophicLevel: "營養階層",
  globalHabitat: "全球主要棲地",
  foragingStrata: "覓食層級",
  trophicNiche: "營養生態位",
  family: "科",
  order: "目",
  protected: "法定保育",
  trait: "其他特徵（食性、海拔等）",
  sound: "聲音來源",
  rank: "分類階層",
  source: "生態資料來源",
  redlist: "臺灣紅皮書",
  iucn: "IUCN 紅皮書",
};

// Resolve one candidate into values for the selected catalog filter.
export function filterValues(c: Candidate, key: FilterKey): string[] {
  const e = c.ecology;
  switch (key) {
    case "habitat":
      return e?.habitat.length
        ? [
            ...e.habitat,
            ...Object.entries(HABITAT_GROUPS)
              .filter(([, v]) => v.some((x) => e.habitat.includes(x)))
              .map(([k]) => k),
          ]
        : ["未提供"];
    case "group":
      return [c.ecoGroup ?? "其他／未歸類"];
    case "endemic":
      return [endemicLabel(c)];
    case "abundance":
      return e?.abundance.length
        ? [...new Set(e.abundance.map((v) => (v === "常見" ? "普遍" : v)))]
        : ["未提供"];
    case "residency":
      return e?.residency.length ? e.residency : ["未提供"];
    case "origin":
      return [nativeLabel(c)];
    case "family":
      return [c.taxon?.taxonomy.Family || c.family || "未提供"];
    case "order":
      return [c.taxon?.taxonomy.Order || "未提供"];
    case "protected":
      return [
        c.taxon?.protected
          ? "第 " + c.taxon.protected + " 級"
          : "TaiCOL 未列等級",
      ];
    case "trait":
      return allTraits(c).length ? allTraits(c) : ["未提供"];
    case "sound":
      return [
        ...(c.officialAudio ? ["TaiEOL 有授權錄音"] : []),

        ...(c.tbiaAudio?.url || c.tbiaMedia?.some((m) => m.kind === "audio")
          ? ["TBIA 錄音來源"]
          : []),

        ...(e?.soundLinks.length ? ["農業部圖鑑錄音（需核對授權）"] : []),

        ...(c.audio ? [mediaProvider(c.audio) + " 錄音"] : []),

        ...(!c.officialAudio &&
        !(c.tbiaAudio?.url || c.tbiaMedia?.some((m) => m.kind === "audio")) &&
        !e?.soundLinks.length &&
        !c.audio
          ? ["未提供"]
          : []),
      ];
    case "rank":
      return [rankLabel(c.rank)];
    case "redlist":
      return [c.taxon?.redlist || "未提供"];
    case "iucn":
      return [c.taxon?.iucn || "未提供"];
    case "lifestyle":
    case "trophicNiche":
    case "trophicLevel":
    case "globalHabitat":
    case "foragingStrata":
      return e?.[key]?.length
        ? e[key]!.map((v) => v.replace(/（[^）]+）$/, ""))
        : ["未提供"];
    case "source":
      return e?.fieldSources
        ? [...new Set(Object.values(e.fieldSources).map((x) => x.sourceName))]
        : [e?.sourceName || "尚無生態文獻"];
  }
}

// Only expose filters with a usable value in the current dataset.
const missingValues = new Set([
  "",
  "未提供",
  "尚無生態文獻",
  "TaiCOL 未列等級",
  "其他／未歸類",
]);

// Expose only filters that contain usable values in the current dataset.
export function filterOptions(
  candidates: Candidate[],
): Record<FilterKey, string[]> {
  return Object.fromEntries(
    (Object.keys(FILTER_LABELS) as FilterKey[]).map((key) => [
      key,
      [
        ...new Set(
          candidates
            .flatMap((c) => filterValues(c, key))
            .filter((v) => !missingValues.has(v)),
        ),
      ].sort((a, b) => a.localeCompare(b, "zh-Hant")),
    ]),
  ) as Record<FilterKey, string[]>;
}

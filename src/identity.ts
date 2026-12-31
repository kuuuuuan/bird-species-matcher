/** Resolves taxonomic identities using TaiCOL accepted names and explicitly listed synonyms, preserving rank and scope. */
import type { Candidate } from "./types";

// Normalize Traditional Chinese names before comparing source labels.
export const normalizeZh = (s: string) =>
  s.replace(/臺/g, "台").replace(/\s+/g, "").trim();

// Extract a canonical scientific name and reject incomplete rank fragments.
export function scientificKey(s: string): string {
  const m = s
    .trim()
    .match(/^([A-Z][a-z]+)\s+([a-z][a-z-]+)(?:\s+([a-z][a-z-]+))?/);
  return m ? m.slice(1).filter(Boolean).join(" ") : "";
}
export const binomial = (s: string) =>
  scientificKey(s).split(" ").slice(0, 2).join(" ");
export const splitNames = (s?: string | null) =>
  (s ?? "")
    .split(/[、,，;；|\n]/)
    .map(scientificKey)
    .filter(Boolean);
export const speciesName = (c: Candidate) =>
  scientificKey(
    c.taxon?.speciesScientificName ||
      c.taxon?.taxonomy.Species?.split(" · ").pop() ||
      (c.rank === "Species" ? c.scientificName : ""),
  ) || binomial(c.scientificName);
export const chineseNames = (c: Candidate) => [
  ...new Set(
    [
      c.commonName,
      c.taxon?.officialName ?? "",
      c.taxon?.speciesCommonName ?? "",
      ...(c.taxon?.alternativeNames ?? "").split(/[、,，;；|]/),
    ]
      .map(normalizeZh)
      .filter(Boolean),
  ),
];

export type IdentityScope =
  "exact" | "synonym" | "species_reference" | "historical_reference";

export interface IdentityMatch {
  scope: IdentityScope;
  reason: string;
  score: number;
}

// Match exact names first, then rank-safe synonyms and historical references.
export function matchIdentity(
  c: Candidate,
  source: string,
  zh?: string,
  historical = false,
): IdentityMatch | undefined {
  const key = scientificKey(source),
    current = scientificKey(c.scientificName),
    parent = speciesName(c);
  if (!key || !current || !parent) return;
  const nameOK = !zh || chineseNames(c).includes(normalizeZh(zh));
  if (!nameOK) return;
  if (key === current)
    return { scope: "exact", reason: "有效學名相符", score: 100 };
  const sameRank = key.split(" ").length === current.split(" ").length;
  const synonyms = splitNames(c.taxon?.synonyms);
  const parents = splitNames(c.taxon?.speciesSynonyms);
  if (sameRank && synonyms.includes(key))
    return { scope: "synonym", reason: "TaiCOL 同階層同物異名相符", score: 90 };
  if (
    c.rank === "Subspecies" &&
    key.split(" ").length === 2 &&
    (key === parent || parents.includes(key))
  )
    return {
      scope: "species_reference",
      reason: "TaiCOL 上層物種有效學名／種級同物異名相符",
      score: 80,
    };
  // An old broad species name is NOT a species synonym just because a historical trinomial includes it.
  // For a Taiwanese local guide only, an explicit Chinese match + old trinomial is useful as a labelled historical reference.
  const genderVariant = (a: string, b: string) => {
    const [ga, ea] = a.split(" "),
      [gb, eb] = b.split(" ");
    return (
      ga === gb &&
      !!ea &&
      !!eb &&
      /(?:us|a|um)$/.test(ea) &&
      /(?:us|a|um)$/.test(eb) &&
      ea.replace(/(?:us|a|um)$/, "") === eb.replace(/(?:us|a|um)$/, "")
    );
  };
  if (
    historical &&
    zh &&
    key.split(" ").length === 2 &&
    [...synonyms, ...parents].some(
      (n) =>
        n.split(" ").length === 3 &&
        (binomial(n) === key || genderVariant(binomial(n), key)),
    )
  )
    return {
      scope: "historical_reference",
      reason:
        "中文名與 TaiCOL 歷史亞種學名（含性別詞尾變體）吻合；舊分類範圍較廣，僅作臺灣文獻參考",
      score: 60,
    };
}

/** Merges local ecology first, then global reference fields, preserving provenance for every selected field. */
import {
  ECOLOGY_FIELDS,
  type EcologyProfile,
  type EcologyField,
  type FieldProvenance,
} from "./types";
import type { ReferenceResult, ReferenceSource } from "./reference-traits";
export const ECOLOGY_LABELS: Record<EcologyField, string> = {
  habitat: "臺灣文獻棲地",
  abundance: "在臺常見程度",
  residency: "遷留型態",
  elevation: "海拔",
  features: "形態特徵",
  diet: "食性",
  behavior: "行為習性",
  lifestyle: "主要生活型態",
  trophicNiche: "營養生態位",
  trophicLevel: "營養階層",
  foragingStrata: "覓食層級",
  measurements: "形態測量",
  globalHabitat: "全球主要棲地",
  seasonalStatus: "臺灣遷留與常見程度（配對）",
};

// Merge field values while preserving the source and scope for each field.
export function mergeEcology(
  moa: EcologyProfile | undefined,
  refs: Partial<Record<ReferenceSource, ReferenceResult>>,
): EcologyProfile | undefined {
  const sources: NonNullable<EcologyProfile["fieldSources"]> = {};
  const fields: Partial<Record<EcologyField, string[]>> = {};

  // Adapt a matched reference result to the shared field-provenance shape.
  const reference = (key: ReferenceSource, field: EcologyField) => {
    const x = refs[key],
      v = x?.fields?.[field];
    if (x?.status !== "matched" || !x.source || !v?.length) return;
    const source = { ...x.source };
    if (key === "elton") {
      if (field === "diet")
        source.raw = "Diet-Certainty=" + (x.raw?.["Diet.Certainty"] ?? "");
      if (field === "foragingStrata")
        source.raw =
          "ForStrat-SpecLevel=" + (x.raw?.["ForStrat.SpecLevel"] ?? "");
      if (field === "measurements") {
        source.raw = "BodyMass-Source=" + (x.raw?.["BodyMass.Source"] ?? "");
        source.citation =
          (source.citation ?? "") +
          "；體重原始資料來源見 BodyMass-Source（Smith et al. 2003 / Dunning 2007）。";
      }
    }
    return { values: v, source };
  };

  // Capture the optional MOA profile as a local fallback for each field.
  const moaSource: FieldProvenance | undefined = moa
    ? {
        sourceName: moa.sourceName,
        sourceUrl: moa.sourceUrl,
        sourceScientificName: moa.sourceScientificName,
        scope: moa.scope,
        method: "automatic_rules",
        retrievedAt: moa.retrievedAt,
        citation: moa.sourceCitation,
      }
    : undefined;

  // Apply Taiwan-first priority, then use global traits only for suitable fields.
  for (const field of ECOLOGY_FIELDS) {
    const local =
      moa?.[field]?.length && moaSource
        ? { values: moa[field]!, source: moaSource }
        : undefined;
    const twbf = reference("twbf", field);
    const avonet = reference("avonet", field),
      elton = reference("elton", field);
    // Global sources never supply Taiwanese residency/abundance or a local habitat label.
    const taiwanAuthoritative =
      refs.twbf &&
      ["matched", "no_data"].includes(refs.twbf.status) &&
      Boolean(refs.twbf.source?.raw?.trim());
    const pick = ["residency", "abundance", "seasonalStatus"].includes(field)
      ? (twbf ?? (taiwanAuthoritative ? undefined : local))
      : (local ??
        (field === "diet" || field === "foragingStrata"
          ? (elton ?? avonet)
          : (avonet ?? elton)));
    if (pick) {
      fields[field] = pick.values;
      sources[field] = pick.source;
    }
  }

  // Keep sound provenance separate because recordings are media, not ecological fields.
  if (moa?.soundLinks?.length && moaSource) sources.soundLinks = moaSource;

  // Generate a new summary from the selected fields, rather than retain an obsolete MOA abundance sentence.
  const description = ECOLOGY_FIELDS.filter(
    (k) => k !== "measurements" && k !== "seasonalStatus" && fields[k]?.length,
  )
    .map((k) => ECOLOGY_LABELS[k] + "：" + fields[k]!.join("、") + "。")
    .join("\n");
  if (!description && !Object.keys(fields).length && !moa?.soundLinks?.length)
    return;
  const primary = moaSource ?? Object.values(sources)[0];
  return {
    sourceName: primary?.sourceName ?? "",
    sourceUrl: primary?.sourceUrl ?? "",
    sourceScientificName: primary?.sourceScientificName ?? "",
    scope: "各欄位依來源及適用範圍標示",
    habitat: [],
    abundance: [],
    residency: [],
    elevation: [],
    features: [],
    diet: [],
    behavior: [],
    ...fields,
    description,
    retrievedAt: primary?.retrievedAt ?? "",
    soundLinks: moa?.soundLinks ?? [],
    method: "merged_sources",
    fieldSources: sources,
  };
}

/**
 * Resolves display provenance from existing media URLs and API source fields.
 * No taxa, descriptions, or media are supplied manually by this module.
 */
import type { Candidate, MediaAsset, EcologyField } from "./types";

export interface Source {
  label: string;
  url?: string;
}
export const observationSource: Source = {
  label: "原始調查 CSV（data/raw/birds.csv）",
};
export const taxonomySource = (c: Candidate): Source => ({
  label: "TaiCOL 臺灣物種名錄",
  url: c.taxon?.source || c.sourceUrl,
});
export const groupSource = (c: Candidate): Source => ({
  label: "專案分類規則（依 TaiCOL 目、科）",
  url: c.sourceUrl,
});
export const ecologySource = (
  c: Candidate,
  field?: EcologyField | "description" | "soundLinks",
): Source => {
  const v = field ? c.ecology?.fieldSources?.[field] : undefined;
  return v
    ? { label: v.sourceName, url: v.sourceUrl }
    : {
        label: c.ecology?.sourceName || "生態資料來源",
        url: c.ecology?.sourceUrl,
      };
};
export function mediaProvider(asset: MediaAsset | undefined): string {
  if (!asset) return "";
  for (const value of [asset.pageUrl, asset.url]) {
    try {
      const host = new URL(value).hostname.toLowerCase();
      for (const [domain, label] of [
        ["inaturalist.org", "iNaturalist"],
        ["wikimedia.org", "Wikimedia Commons"],
        ["xeno-canto.org", "Xeno-canto"],
        ["taieol.tw", "TaiEOL"],
        ["tbiadata.tw", "TBIA"],
      ]) {
        if (host === domain || host.endsWith("." + domain)) return label;
      }
    } catch {
      /* Do not guess a provider from an invalid URL. */
    }
  }
  return "媒體原始來源";
}
export function imageChoice(c: Candidate) {
  const asset = c.tbiaImage?.url
    ? c.tbiaImage
    : c.image?.url
      ? c.image
      : undefined;
  return {
    asset,
    source: {
      label: asset === c.tbiaImage && asset ? "TBIA" : mediaProvider(asset),
      url: asset?.pageUrl,
    },
  };
}
export function audioChoice(c: Candidate) {
  const asset = c.officialAudio?.url
    ? c.officialAudio
    : c.tbiaAudio?.url
      ? c.tbiaAudio
      : c.audio?.url
        ? c.audio
        : undefined;
  return {
    asset,
    source: {
      label:
        asset && asset === c.officialAudio
          ? "TaiEOL"
          : asset && asset === c.tbiaAudio
            ? "TBIA"
            : mediaProvider(asset),
      url: asset?.pageUrl,
    },
  };
}

/**
 * Parses TaiEOL API responses and selects eligible bird audio
 * resources based on taxonomic identity, attribution,
 * media format, and supported license conditions.
 */
import type { Candidate, MediaAsset } from "./types";
type Media = {
  url?: string;
  licence?: string;
  authors?: string;
  citation?: string;
};
type Entry = {
  taxonID?: string;
  scientificName?: string;
  permanentLink?: string;
  rightsHolder?: string;
  datasetName?: string;
  associateMedia?: Media[];
};
const https = (v: unknown): v is string =>
  typeof v === "string" && v.startsWith("https://");
export function extractEntries(data: unknown): Entry[] {
  if (Array.isArray(data)) return data.flatMap(extractEntries);
  if (!data || typeof data !== "object") return [];
  const o = data as Entry;
  if (Array.isArray(o.associateMedia)) return [o];
  return Object.values(data as Record<string, unknown>).flatMap(extractEntries);
}
export function pickTaiEolAudio(
  entries: Entry[],
  candidate: Candidate,
): MediaAsset | undefined {
  for (const e of entries) {
    if (
      e.taxonID !== candidate.taxonId ||
      e.scientificName?.trim() !== candidate.scientificName ||
      !https(e.permanentLink)
    )
      continue;
    for (const m of e.associateMedia ?? []) {
      if (
        !https(m.url) ||
        !/(?:\.mp3|\.wav|\.ogg|\.m4a|\.flac)(?:[?#]|$)/i.test(m.url) ||
        !https(m.licence) ||
        !m.authors ||
        !m.citation
      )
        continue;
      // Embed only clear, redistribution-compatible CC BY/CC0 licences.
      if (
        !/^https:\/\/creativecommons\.org\/(licenses\/by\/|publicdomain\/zero\/)/i.test(
          m.licence,
        )
      )
        continue;
      return {
        url: m.url,
        pageUrl: e.permanentLink,
        title: m.citation,
        artist:
          m.authors + " · " + (e.datasetName || e.rightsHolder || "TaiEOL"),
        license: m.licence.includes("/zero/") ? "CC0" : "CC BY",
        licenseUrl: m.licence,
      };
    }
  }
}

/**
 * Builds TBIA V2 occurrence API queries, validates response
 * structures, and normalizes bird media records according
 * to scientific identity, source information, and license data.
 */
import type { Candidate, MediaAsset, TbiaMediaLink } from "./types";
import { scientificKey } from "./moa";
export const TBIA_URL = "https://tbiadata.tw/api/v2/occurrence";
type Kind = "image" | "audio";
const val = (v: unknown) => (typeof v === "string" ? v.trim() : "");
function safeUrl(v: unknown) {
  try {
    const u = new URL(val(v));
    return u.protocol === "https:" && !u.username && !u.password ? u.href : "";
  } catch {
    return "";
  }
}
export function tbiaQuery(taxonId: string, kind: Kind) {
  const u = new URL(TBIA_URL);
  u.search = new URLSearchParams({
    taxonID: taxonId,
    hasMedia: "true",
    mediaType: kind,
    limit: "20",
  }).toString();
  return u.href;
}
export function parseTbiaPage(x: unknown): {
  data: Record<string, unknown>[];
  next: string | null;
} {
  if (!x || typeof x !== "object") throw Error("TBIA 回傳不是 JSON 物件");
  const v = x as {
    status?: { code?: number };
    data?: unknown;
    links?: { next?: unknown };
  };
  if (
    v.status?.code !== 200 ||
    !Array.isArray(v.data) ||
    !v.links ||
    !("next" in v.links)
  )
    throw Error("TBIA API V2 狀態／結構異常");
  const next = v.links.next;
  if (next !== null) {
    if (typeof next !== "string") throw Error("不正確的分頁網址");
    const u = new URL(next);
    if (
      u.origin !== "https://tbiadata.tw" ||
      u.pathname !== "/api/v2/occurrence"
    )
      throw Error("拒絕非 TBIA occurrence 的分頁網址");
  }
  if (v.data.some((a) => !a || typeof a !== "object" || Array.isArray(a)))
    throw Error("TBIA 紀錄結構異常");
  return { data: v.data, next: next as string | null };
}
const fileType = (url: string): Kind | "video" | null => {
  const p = new URL(url).pathname;
  if (/\.(?:jpe?g|png|gif|webp|avif)$/i.test(p)) return "image";
  if (/\.(?:mp3|wav|ogg|oga|m4a|flac|aac)$/i.test(p)) return "audio";
  if (/\.(?:mp4|webm|mov)$/i.test(p)) return "video";
  return null;
};
const cc0 = (s: string) =>
  /^(?:CC0(?:\s*1\.0)?|https?:\/\/creativecommons\.org\/publicdomain\/zero\/1\.0\/?(?:deed\.[a-z-]+)?)$/i.test(
    s.trim(),
  );
export function normalizeTbia(
  rows: Record<string, unknown>[],
  c: Candidate,
  kind: Kind,
): TbiaMediaLink[] {
  const result: TbiaMediaLink[] = [];
  for (const r of rows) {
    // Only accept exact canonical taxon; observation names/recordedBy do not establish authorship.
    if (
      val(r.taxonID) !== c.taxonId ||
      !val(r.scientificName) ||
      scientificKey(val(r.scientificName)) !== scientificKey(c.scientificName)
    )
      continue;
    const urls = val(r.associatedMedia).split("|"),
      licenses = val(r.mediaLicense).split("|");
    for (let i = 0; i < urls.length; i++) {
      const url = safeUrl(urls[i]);
      if (!url) continue;
      const type = fileType(url);
      if (type && type !== kind) continue;
      const license = urls.length === licenses.length ? licenses[i].trim() : "";
      const pageUrl =
        safeUrl(r.references) ||
        safeUrl(r.resourceCitationIdentifier) ||
        tbiaQuery(c.taxonId, kind);
      const embeddable = type === kind && cc0(license) && !!val(r.partnerName);
      result.push({
        kind,
        url,
        pageUrl,
        license: license || "未確認",
        partner: val(r.partnerName) || val(r.sourceDatabase) || "未提供",
        dataset: val(r.datasetName),
        recordId: val(r.tbiaID),
        creator: "",
        reportedObserver: val(r.recordedBy),
        embeddable,
        note: embeddable
          ? "CC0；來源提供者非必然為媒體作者。"
          : "請至來源確認媒體類型、作者、授權；不自動嵌入。" +
            (!type ? " 此網址無法辨別檔案類型。" : ""),
      });
    }
  }
  return [...new Map(result.map((r) => [r.url, r])).values()];
}
export function tbiaAsset(
  links: TbiaMediaLink[],
  kind: Kind,
): MediaAsset | undefined {
  const r = links.find((l) => l.kind === kind && l.embeddable);
  return r
    ? {
        url: r.url,
        pageUrl: r.pageUrl,
        title: "TBIA " + kind,
        artist: "來源提供單位：" + r.partner,
        license: r.license,
        licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
      }
    : undefined;
}

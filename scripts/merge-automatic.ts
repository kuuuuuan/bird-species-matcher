/**
 * Merges previously collected MOA ecological profiles and TBIA
 * media results into the public datasets without legacy manual references.
 */
import { mergeAutomatic, candidates } from "./automation-common";
mergeAutomatic();
console.log("已合併 API 與自動爬蟲成果");

const all = candidates();
const host = (url: string | undefined, domain: string) => {
  try {
    const h = new URL(url ?? "").hostname;
    return h === domain || h.endsWith("." + domain);
  } catch {
    return false;
  }
};
console.table(
  [
    ["TaiCOL", all.filter((c) => c.taxon).length],
    [
      "MOA 成功擷取",
      all.filter((c) => c.moaStatus === "automatic_rules").length,
    ],
    [
      "TWBF 已採用",
      all.filter((c) =>
        Object.values(c.ecology?.fieldSources ?? {}).some((v) =>
          v.sourceName.includes("臺灣鳥類名錄"),
        ),
      ).length,
    ],
    [
      "AVONET 已採用",
      all.filter((c) =>
        Object.values(c.ecology?.fieldSources ?? {}).some((v) =>
          v.sourceName.includes("AVONET"),
        ),
      ).length,
    ],
    [
      "EltonTraits 已採用",
      all.filter((c) =>
        Object.values(c.ecology?.fieldSources ?? {}).some((v) =>
          v.sourceName.includes("EltonTraits"),
        ),
      ).length,
    ],
    [
      "TBIA 圖片連結",
      all.filter((c) => c.tbiaMedia?.some((m) => m.kind === "image")).length,
    ],
    [
      "TBIA 鳥鳴連結",
      all.filter((c) => c.tbiaMedia?.some((m) => m.kind === "audio")).length,
    ],
    ["TaiEOL 鳥鳴", all.filter((c) => c.officialAudio).length],
    [
      "iNaturalist 圖片",
      all.filter((c) => host(c.image?.pageUrl, "inaturalist.org")).length,
    ],
    [
      "Commons 圖片",
      all.filter((c) => host(c.image?.pageUrl, "wikimedia.org")).length,
    ],
    [
      "Commons 鳥鳴",
      all.filter((c) => host(c.audio?.pageUrl, "wikimedia.org")).length,
    ],
    [
      "Xeno-canto 鳥鳴",
      all.filter((c) => host(c.audio?.pageUrl, "xeno-canto.org")).length,
    ],
  ].map(([source, count]) => ({ 來源: source, 覆蓋: count, 候選: all.length })),
);

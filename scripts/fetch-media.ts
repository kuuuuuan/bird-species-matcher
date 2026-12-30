/**
 * Retrieves supplementary bird photographs and audio recordings
 * from iNaturalist, Wikimedia Commons, and Xeno-canto,
 * using cached results and species identity verification.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import type { Candidate, MediaAsset } from "../src/types";
import { matchesScientificIdentity } from "../src/catalog";

const root = resolve(import.meta.dirname, "..");
const dataPath = resolve(root, "public/data/birds.json");
const cachePath = resolve(root, "data/api-cache/commons-media.json");
const envPath = resolve(root, ".env");
if (existsSync(envPath)) process.loadEnvFile(envPath);
// Load and validate optional API credentials.
const xenoCantoApiKey = process.env.XENO_CANTO_API_KEY?.trim() ?? "";

const hasXenoCantoKey = xenoCantoApiKey.length > 0;

const refreshMedia = process.argv.includes("--refresh");

interface BirdItem {
  reviewId: string;
  originalName: string;
  normalizedName: string;
  totalCount: number;
  routeCounts: Record<string, number>;
  candidates: Candidate[];
  candidateStatus: "unique" | "multiple" | "not_found" | "fetch_failed";
}

type MediaSource =
  "iNaturalist" | "Wikimedia Commons" | "Xeno-canto" | "Unknown";

interface CachedMedia {
  imageChecked: boolean;
  image: MediaAsset | null;
  imageSource?: MediaSource;

  iNaturalistChecked?: boolean;
  commonsImageChecked?: boolean;

  audioChecked: boolean;
  audio: MediaAsset | null;
  audioSource?: MediaSource;

  commonsAudioChecked?: boolean;
  xenoCantoChecked?: boolean;
}

// Load cached media and migrate previous cache versions.
const loadedCache = existsSync(cachePath)
  ? (JSON.parse(readFileSync(cachePath, "utf8")) as {
      version?: number;
      records?: Record<string, CachedMedia>;
    } & Record<string, CachedMedia | number | undefined>)
  : null;

const cache: Record<string, CachedMedia> = refreshMedia
  ? {}
  : (loadedCache?.records ??
    (loadedCache as Record<string, CachedMedia> | null) ??
    {});

// Identify media providers from previously cached URLs.
function detectMediaSource(asset: MediaAsset | null | undefined): MediaSource {
  if (!asset) return "Unknown";

  const urls = [asset.url, asset.pageUrl];

  for (const value of urls) {
    try {
      const host = new URL(value).hostname.toLowerCase();

      if (host === "inaturalist.org" || host.endsWith(".inaturalist.org")) {
        return "iNaturalist";
      }

      if (host === "wikimedia.org" || host.endsWith(".wikimedia.org")) {
        return "Wikimedia Commons";
      }

      if (host === "xeno-canto.org" || host.endsWith(".xeno-canto.org")) {
        return "Xeno-canto";
      }
    } catch {
      // Ignore invalid or missing URLs.
    }
  }

  return "Unknown";
}

// Migrate existing cache records without discarding valid media.
if (!refreshMedia && loadedCache?.version !== 3) {
  for (const entry of Object.values(cache)) {
    if (!entry || typeof entry !== "object") continue;

    entry.imageSource = entry.image
      ? detectMediaSource(entry.image)
      : undefined;

    entry.audioSource = entry.audio
      ? detectMediaSource(entry.audio)
      : undefined;

    entry.iNaturalistChecked = entry.imageSource === "iNaturalist";

    entry.commonsImageChecked = entry.imageSource === "Wikimedia Commons";

    entry.commonsAudioChecked = entry.audioSource === "Wikimedia Commons";

    entry.xenoCantoChecked = entry.audioSource === "Xeno-canto";

    entry.imageChecked = Boolean(entry.image);
    entry.audioChecked = Boolean(entry.audio);
  }
}

function saveCache(): void {
  mkdirSync(resolve(root, "data/api-cache"), { recursive: true });

  writeFileSync(
    cachePath,
    JSON.stringify(
      {
        version: 3,
        records: cache,
      },
      null,
      2,
    ),
    "utf8",
  );
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolvePromise) =>
    setTimeout(resolvePromise, milliseconds),
  );
}

class MediaRateLimitError extends Error {}

let lastRequestAt = 0;

interface MediaWikiPage {
  title?: string;
  imageinfo?: Array<{
    url?: string;
    thumburl?: string;
    descriptionurl?: string;
    extmetadata?: Record<string, { value?: string }>;
  }>;
}

interface INaturalistTaxon {
  id: number;
  name: string;
  default_photo?: {
    id?: number;
    medium_url?: string;
    url?: string;
    attribution_name?: string;
    license_code?: string;
  };
}

if (!existsSync(dataPath)) throw new Error("請先執行 npm run fetch:taicol");

const data = JSON.parse(readFileSync(dataPath, "utf8")) as {
  rows: Array<Record<string, string>>;
  items: BirdItem[];
};

function cleanMetadata(value: string | undefined): string {
  return (value ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeSearchText(value: string): string {
  return cleanMetadata(value).replace(/[_-]/g, " ").toLowerCase();
}

function isSpeciesMedia(candidate: Candidate, text: string): boolean {
  return matchesScientificIdentity(
    candidate.scientificName,
    normalizeSearchText(text),
  );
}

async function fetchCommonsAsset(
  format: "bitmap" | "audio",
  searchTerm: string,
  candidate: Candidate,
): Promise<MediaAsset | undefined> {
  const url = new URL("https://commons.wikimedia.org/w/api.php");
  const params = {
    action: "query",
    generator: "search",
    gsrsearch: `filetype:${format} ${searchTerm}`,
    gsrnamespace: "6",
    gsrlimit: "1",
    prop: "imageinfo",
    iiprop: "url|extmetadata",
    iiurlwidth: "1280",
    format: "json",
    formatversion: "2",
  };
  for (const [key, value] of Object.entries(params))
    url.searchParams.set(key, value);

  let lastError: Error | null = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const wait = Math.max(0, 1100 - (Date.now() - lastRequestAt));
      if (wait) await delay(wait);
      lastRequestAt = Date.now();
      const response = await fetch(url, {
        headers: {
          "User-Agent": "BirdSpeciesMatcher/1.0 (educational bird catalog)",
        },
        signal: AbortSignal.timeout(25_000),
      });
      if (response.status === 429) {
        throw new MediaRateLimitError(
          "Wikimedia Commons 回應 429（請求過於頻繁）",
        );
      }
      if (!response.ok)
        throw new Error(`Wikimedia Commons 回應 ${response.status}`);
      const payload = (await response.json()) as {
        error?: { info?: string };
        query?: { pages?: MediaWikiPage[] };
      };
      if (payload.error) {
        const message = payload.error.info ?? "Wikimedia Commons 查詢失敗";
        if (message.toLowerCase().includes("too busy"))
          throw new MediaRateLimitError(message);
        throw new Error(message);
      }

      const page = payload.query?.pages?.[0];
      const imageInfo = page?.imageinfo?.[0];
      if (!page || !imageInfo) return undefined;
      const metadata = imageInfo.extmetadata ?? {};
      const identityText = [
        page.title,
        metadata.ObjectName?.value,
        metadata.Categories?.value,
        metadata.ImageDescription?.value,
        metadata.Description?.value,
      ]
        .filter(Boolean)
        .join(" ");
      if (!isSpeciesMedia(candidate, identityText)) return undefined;
      if (
        format === "bitmap" &&
        /\b(specimen|study skin|taxiderm(?:y|ied))\b/i.test(
          normalizeSearchText(identityText),
        )
      ) {
        return undefined;
      }
      return {
        url:
          format === "bitmap"
            ? (imageInfo.thumburl ?? imageInfo.url ?? "")
            : (imageInfo.url ?? ""),
        pageUrl: imageInfo.descriptionurl ?? "",
        title:
          cleanMetadata(metadata.ObjectName?.value) ||
          (page.title ?? "").replace(/^File:/, ""),
        artist: cleanMetadata(metadata.Artist?.value) || "作者未提供",
        license:
          cleanMetadata(metadata.LicenseShortName?.value) ||
          "授權資訊請見來源頁",
        licenseUrl: metadata.LicenseUrl?.value ?? "",
      };
    } catch (error) {
      if (error instanceof MediaRateLimitError) throw error;
      lastError = error as Error;
      if (attempt < 3) await delay(attempt * 1000);
    }
  }
  throw lastError ?? new Error("Wikimedia Commons 查詢失敗");
}

async function fetchINaturalistImage(
  candidate: Candidate,
): Promise<MediaAsset | undefined> {
  const url = new URL("https://api.inaturalist.org/v1/taxa/autocomplete");
  url.searchParams.set("q", candidate.scientificName);
  url.searchParams.set("per_page", "10");
  const wait = Math.max(0, 1100 - (Date.now() - lastRequestAt));
  if (wait) await delay(wait);
  lastRequestAt = Date.now();
  const response = await fetch(url, {
    headers: {
      "User-Agent": "BirdSpeciesMatcher/1.0 (educational bird catalog)",
    },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`iNaturalist 回應 ${response.status}`);
  const payload = (await response.json()) as { results?: INaturalistTaxon[] };
  const results = payload.results ?? [];
  const taxon = results.find((result) =>
    isSpeciesMedia(candidate, result.name),
  );
  const photo = taxon?.default_photo;
  if (
    !taxon ||
    !photo ||
    !photo.license_code ||
    !(photo.medium_url || photo.url)
  )
    return undefined;

  const licenseCodes: Record<string, { name: string; url: string }> = {
    cc0: {
      name: "CC0",
      url: "https://creativecommons.org/publicdomain/zero/1.0/",
    },
    "cc-by": {
      name: "CC BY",
      url: "https://creativecommons.org/licenses/by/4.0/",
    },
    "cc-by-sa": {
      name: "CC BY-SA",
      url: "https://creativecommons.org/licenses/by-sa/4.0/",
    },
    "cc-by-nc": {
      name: "CC BY-NC",
      url: "https://creativecommons.org/licenses/by-nc/4.0/",
    },
    "cc-by-nc-sa": {
      name: "CC BY-NC-SA",
      url: "https://creativecommons.org/licenses/by-nc-sa/4.0/",
    },
    "cc-by-nd": {
      name: "CC BY-ND",
      url: "https://creativecommons.org/licenses/by-nd/4.0/",
    },
  };
  const license = licenseCodes[photo.license_code];
  if (!license) return undefined;
  return {
    url: photo.medium_url ?? photo.url ?? "",
    pageUrl: photo.id
      ? `https://www.inaturalist.org/photos/${photo.id}`
      : `https://www.inaturalist.org/taxa/${taxon.id}`,
    title: candidate.commonName,
    artist: photo.attribution_name ?? "作者未提供",
    license: license.name,
    licenseUrl: license.url,
  };
}

async function fetchXenoCantoAudio(
  candidate: Candidate,
): Promise<MediaAsset | undefined> {
  const apiKey = xenoCantoApiKey;
  if (!hasXenoCantoKey) return undefined;
  const [genus, species] = candidate.scientificName.trim().split(/\s+/);
  if (!genus || !species) return undefined;

  const url = new URL("https://xeno-canto.org/api/3/recordings");
  url.searchParams.set("query", `gen:${genus} sp:${species}`);
  url.searchParams.set("per_page", "20");
  url.searchParams.set("key", apiKey);
  const response = await fetch(url, {
    headers: {
      "User-Agent": "BirdSpeciesMatcher/1.0 (educational bird catalog)",
      accept: "application/json",
    },
    signal: AbortSignal.timeout(25_000),
  });
  if (!response.ok) throw new Error(`Xeno-canto 回應 ${response.status}`);
  const payload = (await response.json()) as {
    error?: { message?: string };
    recordings?: Array<{
      id?: string;
      gen?: string;
      sp?: string;
      en?: string;
      type?: string;
      rec?: string;
      url?: string;
      file?: string;
      lic?: string;
    }>;
  };
  if (payload.error)
    throw new Error(payload.error.message ?? "Xeno-canto 查詢失敗");

  const recording = payload.recordings?.find(
    (entry) =>
      entry.gen?.toLowerCase() === genus.toLowerCase() &&
      entry.sp?.toLowerCase() === species.toLowerCase() &&
      Boolean(entry.file && entry.url && entry.lic),
  );
  if (!recording?.file || !recording.url || !recording.lic) return undefined;
  const licensePath = new URL(recording.lic).pathname
    .split("/")
    .filter(Boolean);
  const version = licensePath.pop() ?? "";
  const licenseName = (licensePath.pop() ?? "")
    .split("-")
    .map((part) => part.toUpperCase())
    .join("-");
  const license = `CC ${licenseName} ${version}`.trim();
  return {
    url: recording.file,
    pageUrl: recording.url,
    title: `${candidate.scientificName} · ${candidate.commonName} ${recording.type || "鳥鳴"}${recording.id ? ` · XC${recording.id}` : ""}`,
    artist: recording.rec ?? "作者未提供",
    license,
    licenseUrl: recording.lic,
  };
}

async function findAsset(
  format: "bitmap" | "audio",
  candidate: Candidate,
): Promise<MediaAsset | undefined> {
  const scientificName = candidate.scientificName.trim();
  const terms = [scientificName, candidate.commonName].filter(
    (term, index, list) => term && list.indexOf(term) === index,
  );
  for (const term of terms) {
    let asset: MediaAsset | undefined;
    try {
      asset = await fetchCommonsAsset(format, term, candidate);
    } catch (error) {
      if (error instanceof MediaRateLimitError) throw error;
      throw error;
    }
    if (asset) return asset;
  }
  return undefined;
}

const uniqueCandidates = new Map<string, Candidate>();
for (const item of data.items) {
  for (const candidate of item.candidates)
    uniqueCandidates.set(candidate.taxonId, candidate);
}

// Track source-specific retrieval results.
interface SourceStats {
  queries: number;
  found: number;
  notFound: number;
  failed: number;
}

function createStats(): SourceStats {
  return {
    queries: 0,
    found: 0,
    notFound: 0,
    failed: 0,
  };
}

const stats = {
  iNaturalistImage: createStats(),
  commonsImage: createStats(),
  commonsAudio: createStats(),
  xenoCantoAudio: createStats(),
};

let completed = 0;
let rateLimited = false;
let xenoCantoBlocked = false;

console.log("\n========== 媒體資料取得 ==========");
console.log(`候選分類群：${uniqueCandidates.size}`);
console.log(`Xeno-canto API Key：${hasXenoCantoKey ? "已設定" : "未設定"}`);
console.log(`快取模式：${refreshMedia ? "強制重新查詢" : "使用既有快取"}`);
console.log("==================================\n");

for (const candidate of uniqueCandidates.values()) {
  const cached: CachedMedia = cache[candidate.taxonId] ?? {
    imageChecked: false,
    image: null,
    audioChecked: false,
    audio: null,
  };

  // ----------------------------------------
  // 1. iNaturalist photographs
  // ----------------------------------------

  if (!cached.image && !cached.iNaturalistChecked) {
    stats.iNaturalistImage.queries++;

    try {
      const photo = await fetchINaturalistImage(candidate);

      cached.iNaturalistChecked = true;

      if (photo?.url) {
        cached.image = photo;
        cached.imageSource = "iNaturalist";
        stats.iNaturalistImage.found++;
      } else {
        stats.iNaturalistImage.notFound++;
      }
    } catch (error) {
      stats.iNaturalistImage.failed++;

      console.warn(
        `iNaturalist 照片查詢「${candidate.scientificName}」失敗：` +
          (error as Error).message,
      );
    }
  }

  // ----------------------------------------
  // 2. Wikimedia Commons photographs
  // ----------------------------------------

  if (!cached.image && !cached.commonsImageChecked && !rateLimited) {
    stats.commonsImage.queries++;

    try {
      const photo = await findAsset("bitmap", candidate);

      cached.commonsImageChecked = true;

      if (photo?.url) {
        cached.image = photo;
        cached.imageSource = "Wikimedia Commons";
        stats.commonsImage.found++;
      } else {
        stats.commonsImage.notFound++;
      }
    } catch (error) {
      stats.commonsImage.failed++;

      console.warn(
        `Commons 照片查詢「${candidate.scientificName}」失敗：` +
          (error as Error).message,
      );

      if (error instanceof MediaRateLimitError) {
        rateLimited = true;
      }
    }
  }

  // ----------------------------------------
  // 3. Validate previously cached audio
  // ----------------------------------------

  if (
    cached.audio &&
    !isSpeciesMedia(candidate, `${cached.audio.title} ${cached.audio.pageUrl}`)
  ) {
    cached.audio = null;
    cached.audioSource = undefined;
    cached.audioChecked = false;
    cached.commonsAudioChecked = false;
    cached.xenoCantoChecked = false;
  }

  // ----------------------------------------
  // 4. Wikimedia Commons audio recordings
  // ----------------------------------------

  if (!cached.audio && !cached.commonsAudioChecked && !rateLimited) {
    stats.commonsAudio.queries++;

    try {
      const audio = await findAsset("audio", candidate);

      cached.commonsAudioChecked = true;

      if (audio?.url) {
        cached.audio = audio;
        cached.audioSource = "Wikimedia Commons";
        stats.commonsAudio.found++;
      } else {
        stats.commonsAudio.notFound++;
      }
    } catch (error) {
      stats.commonsAudio.failed++;

      console.warn(
        `Commons 鳥鳴查詢「${candidate.scientificName}」失敗：` +
          (error as Error).message,
      );

      if (error instanceof MediaRateLimitError) {
        rateLimited = true;
      }
    }
  }

  // ----------------------------------------
  // 5. Xeno-canto audio recordings
  // ----------------------------------------

  if (
    !cached.audio &&
    !cached.xenoCantoChecked &&
    hasXenoCantoKey &&
    !xenoCantoBlocked
  ) {
    stats.xenoCantoAudio.queries++;

    try {
      const audio = await fetchXenoCantoAudio(candidate);

      cached.xenoCantoChecked = true;

      if (audio?.url) {
        cached.audio = audio;
        cached.audioSource = "Xeno-canto";
        stats.xenoCantoAudio.found++;
      } else {
        stats.xenoCantoAudio.notFound++;
      }
    } catch (error) {
      stats.xenoCantoAudio.failed++;

      const message = (error as Error).message;

      console.warn(
        `Xeno-canto 鳥鳴查詢「${candidate.scientificName}」失敗：` + message,
      );

      // Stop repeated requests after authentication
      // errors or provider rate limits.
      if (/\b(401|403|429)\b/.test(message)) {
        xenoCantoBlocked = true;
      }
    }
  }

  // ----------------------------------------
  // 6. Update candidate and cache records
  // ----------------------------------------

  cached.imageChecked =
    Boolean(cached.image) ||
    (Boolean(cached.iNaturalistChecked) && Boolean(cached.commonsImageChecked));

  cached.audioChecked =
    Boolean(cached.audio) ||
    (Boolean(cached.commonsAudioChecked) && Boolean(cached.xenoCantoChecked));

  candidate.image = cached.image ?? undefined;
  candidate.audio = cached.audio ?? undefined;

  cache[candidate.taxonId] = cached;

  saveCache();

  completed++;

  console.log(
    `[${completed}/${uniqueCandidates.size}] ` +
      `${candidate.scientificName}｜` +
      `照片：${cached.image ? (cached.imageSource ?? "Unknown") : "未取得"}｜` +
      `鳥鳴：${cached.audio ? (cached.audioSource ?? "Unknown") : "未取得"}`,
  );
}

for (const item of data.items) {
  for (const candidate of item.candidates) {
    const cached = cache[candidate.taxonId];
    if (!cached) continue;
    candidate.image = cached.image ?? undefined;
    candidate.audio = cached.audio ?? undefined;
  }
}

mkdirSync(resolve(root, "public/data"), { recursive: true });
writeFileSync(dataPath, JSON.stringify(data, null, 2), "utf8");
writeFileSync(
  resolve(root, "public/data/candidates.json"),
  JSON.stringify(
    data.items.map(({ reviewId, originalName, candidates }) => ({
      reviewId,
      originalName,
      candidates,
    })),
    null,
    2,
  ),
  "utf8",
);

// Summarize final media coverage and current-run API results.

const records = [...uniqueCandidates.keys()]
  .map((id) => cache[id])
  .filter(Boolean);

const total = uniqueCandidates.size;

const imageCount = records.filter((record) => Boolean(record.image)).length;

const audioCount = records.filter((record) => Boolean(record.audio)).length;

const missingImages = total - imageCount;
const missingAudio = total - audioCount;

const imageSources = {
  iNaturalist: records.filter((r) => r.image && r.imageSource === "iNaturalist")
    .length,

  commons: records.filter(
    (r) => r.image && r.imageSource === "Wikimedia Commons",
  ).length,

  unknown: records.filter(
    (r) => r.image && (!r.imageSource || r.imageSource === "Unknown"),
  ).length,
};

const audioSources = {
  commons: records.filter(
    (r) => r.audio && r.audioSource === "Wikimedia Commons",
  ).length,

  xenoCanto: records.filter((r) => r.audio && r.audioSource === "Xeno-canto")
    .length,

  unknown: records.filter(
    (r) => r.audio && (!r.audioSource || r.audioSource === "Unknown"),
  ).length,
};

const pendingXenoCanto = records.filter(
  (r) => !r.audio && !r.xenoCantoChecked,
).length;

const totalFailures = Object.values(stats).reduce(
  (sum, source) => sum + source.failed,
  0,
);

function percentage(count: number): string {
  return total ? `${((count / total) * 100).toFixed(1)}%` : "0.0%";
}

console.log("\n========== 媒體資料整理結果 ==========");

console.log(`候選分類群總數：${total}`);
console.log(`本次處理完成：${completed}/${total}`);

console.log("\n【照片來源｜包含既有快取】");

console.table([
  {
    來源: "iNaturalist",
    數量: imageSources.iNaturalist,
  },
  {
    來源: "Wikimedia Commons",
    數量: imageSources.commons,
  },
  {
    來源: "來源未識別",
    數量: imageSources.unknown,
  },
  {
    來源: "未取得",
    數量: missingImages,
  },
]);

console.log(
  `照片覆蓋率：${imageCount}/${total}` + `（${percentage(imageCount)}）`,
);

console.log("\n【鳥鳴來源｜包含既有快取】");

console.table([
  {
    來源: "Wikimedia Commons",
    數量: audioSources.commons,
  },
  {
    來源: "Xeno-canto",
    數量: audioSources.xenoCanto,
  },
  {
    來源: "來源未識別",
    數量: audioSources.unknown,
  },
  {
    來源: "未取得",
    數量: missingAudio,
  },
]);

console.log(
  `鳥鳴覆蓋率：${audioCount}/${total}` + `（${percentage(audioCount)}）`,
);

console.log("\n【本次 API 查詢結果】");

console.table([
  {
    來源: "iNaturalist 照片",
    查詢: stats.iNaturalistImage.queries,
    取得: stats.iNaturalistImage.found,
    無符合資料: stats.iNaturalistImage.notFound,
    失敗: stats.iNaturalistImage.failed,
  },
  {
    來源: "Commons 照片",
    查詢: stats.commonsImage.queries,
    取得: stats.commonsImage.found,
    無符合資料: stats.commonsImage.notFound,
    失敗: stats.commonsImage.failed,
  },
  {
    來源: "Commons 鳥鳴",
    查詢: stats.commonsAudio.queries,
    取得: stats.commonsAudio.found,
    無符合資料: stats.commonsAudio.notFound,
    失敗: stats.commonsAudio.failed,
  },
  {
    來源: "Xeno-canto 鳥鳴",
    查詢: stats.xenoCantoAudio.queries,
    取得: stats.xenoCantoAudio.found,
    無符合資料: stats.xenoCantoAudio.notFound,
    失敗: stats.xenoCantoAudio.failed,
  },
]);

console.log("\n【API 執行狀態】");

console.log(`Xeno-canto API Key：${hasXenoCantoKey ? "已設定" : "未設定"}`);

if (rateLimited) {
  console.warn(
    "Wikimedia Commons 已觸發速率限制，" + "尚未完成的查詢可稍後重跑。",
  );
}

if (xenoCantoBlocked) {
  console.warn(
    "Xeno-canto 因認證、存取權限或速率限制停止查詢，" + "請確認前方錯誤訊息。",
  );
}

if (totalFailures > 0) {
  console.warn(
    `本次共有 ${totalFailures} 次來源查詢失敗，` + "其他成功取得的資料已保留。",
  );
}

if (!hasXenoCantoKey && pendingXenoCanto > 0) {
  console.log(
    `尚有 ${pendingXenoCanto} 個候選分類群未取得鳥鳴，` +
      "可在設定 XENO_CANTO_API_KEY 後重跑。",
  );
} else if (hasXenoCantoKey && pendingXenoCanto > 0) {
  console.log(
    `Xeno-canto API Key 已設定，` +
      `尚有 ${pendingXenoCanto} 個候選分類群待完成查詢。`,
  );
} else if (hasXenoCantoKey && missingAudio > 0) {
  console.log(
    `Xeno-canto 已完成缺少鳥鳴的候選分類群查詢，` +
      `仍有 ${missingAudio} 個未取得符合條件的錄音。`,
  );
} else if (missingAudio === 0) {
  console.log("所有候選分類群均已取得鳥鳴。");
}

console.log("\n【輸出檔案】");
console.log("public/data/birds.json");
console.log("public/data/candidates.json");
console.log("data/api-cache/commons-media.json");

console.log("======================================\n");

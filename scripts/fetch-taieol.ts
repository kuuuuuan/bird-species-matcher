/**
 * Retrieves bird audio recordings from the authenticated TaiEOL
 * API and selects media with verified species identities,
 * identifiable attribution, and supported reuse licenses.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { extractEntries, pickTaiEolAudio } from "../src/taieol";
import type { BirdItem } from "../src/types";
const root = resolve(import.meta.dirname, "..");
if (existsSync(resolve(root, ".env")))
  process.loadEnvFile(resolve(root, ".env"));
const token = process.env.TAIEOL_API_TOKEN?.trim();
if (!token) {
  console.error(
    "請先向 TaiEOL 申請 API Token，設定 TAIEOL_API_TOKEN。原資料未修改。",
  );
  process.exit(0);
}
console.log("TaiEOL API Token：已設定");
const path = resolve(root, "public/data/birds.json"),
  data = JSON.parse(readFileSync(path, "utf8")) as {
    rows: Record<string, string>[];
    items: BirdItem[];
  };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const all = [
  ...new Map(
    data.items.flatMap((i) => i.candidates).map((c) => [c.taxonId, c]),
  ).values(),
];
let requests = 0,
  found = 0,
  attempted = 0,
  failed = 0,
  notFound = 0,
  pending = 0;
for (const c of all) {
  if (requests >= 90) break;
  try {
    attempted++;
    let pages = 1,
      completedPages = 0,
      obtained = false;
    for (let page = 1; page <= pages && requests < 90; page++) {
      if (requests > 0) await sleep(6500);
      requests++;
      const url = new URL(
        "https://data.taieol.tw/api/v2/taieol_object/taxon_id/" +
          encodeURIComponent(c.taxonId),
      );
      url.searchParams.set("token", token);
      url.searchParams.set("per_page", "200");
      url.searchParams.set("page", String(page));
      const r = await fetch(url, { signal: AbortSignal.timeout(25000) });
      if (!r.ok) throw Error("HTTP " + r.status);
      const result = (await r.json()) as {
        status?: unknown;
        meta?: { total?: number; per_page?: number };
      };
      if (typeof result.status === "number" && result.status !== 200)
        throw Error("TaiEOL status " + result.status);
      if (!result.meta || !Number.isFinite(Number(result.meta.total)))
        throw Error("未辨識回傳格式（請檢查 token 與 API 文件）");
      pages = Math.ceil(Number(result.meta.total) / 200);
      completedPages++;
      const asset = pickTaiEolAudio(extractEntries(result), c);
      if (asset) {
        c.officialAudio = asset;
        found++;
        obtained = true;
        break;
      }
    }
    if (!obtained) {
      if (completedPages >= pages) notFound++;
      else pending++;
    }
  } catch (e) {
    failed++;
    console.error(
      "TaiEOL 查詢停止，保留已取得與原資料：",
      c.taxonId,
      e instanceof Error ? e.message.replace(token, "[TOKEN]") : "error",
    );
    process.exitCode = 1;
    break;
  }
}
const byId = new Map(all.map((c) => [c.taxonId, c]));
for (const i of data.items)
  for (const c of i.candidates)
    c.officialAudio = byId.get(c.taxonId)?.officialAudio;
writeFileSync(path, JSON.stringify(data, null, 2));
writeFileSync(
  resolve(root, "public/data/candidates.json"),
  JSON.stringify(
    data.items.map((i) => ({
      reviewId: i.reviewId,
      originalName: i.originalName,
      candidates: i.candidates,
    })),
    null,
    2,
  ),
);
console.table([
  {
    來源: "TaiEOL",
    候選: all.length,
    HTTP請求: requests,
    本次查詢: attempted,
    取得: found,
    無符合資料: notFound,
    失敗: failed,
    未完成: all.length - attempted + pending,
    最終錄音: all.filter((c) => c.officialAudio).length,
  },
]);
if (requests >= 90)
  console.warn("已達本次 90 次請求上限；未完成不代表無資料。");

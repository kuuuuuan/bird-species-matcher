/**
 * Retrieves and caches paginated Taiwanese bird taxonomy data
 * from the TaiCOL API for subsequent taxonomic, ecological,
 * and conservation data enrichment.
 */
import {
  mkdirSync,
  writeFileSync,
  renameSync,
  rmSync,
  existsSync,
} from "node:fs";
import { resolve } from "node:path";
const root = resolve(import.meta.dirname, ".."),
  dest = resolve(root, "data/api-cache/taicol"),
  temp = dest + ".pending";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
rmSync(temp, { recursive: true, force: true });
mkdirSync(temp, { recursive: true });
let pages = 0,
  records = 0;
try {
  let total = 1;
  for (let offset = 0; offset < total; offset += 300) {
    const url =
      "https://api.taicol.tw/v2/taxon?taxon_group=Aves&is_in_taiwan=true&limit=300&offset=" +
      offset;
    const response = await fetch(url, { signal: AbortSignal.timeout(45_000) });
    if (!response.ok) throw Error("TaiCOL HTTP " + response.status);
    const payload = (await response.json()) as {
      status: unknown;
      info: { total: number };
      data: unknown[];
    };
    if (
      !Array.isArray(payload.data) ||
      !payload.data.length ||
      !Number.isFinite(Number(payload.info?.total))
    )
      throw Error("TaiCOL 回傳結構或內容異常");
    total = Number(payload.info.total);
    writeFileSync(
      resolve(temp, "aves-" + offset + ".json"),
      JSON.stringify(payload, null, 2),
    );
    pages++;
    records += payload.data.length;
    console.log("TaiCOL", offset, payload.data.length, total);
    await sleep(500);
  }
  const backup = dest + ".previous";
  if (existsSync(backup)) rmSync(backup, { recursive: true, force: true });
  if (existsSync(dest)) renameSync(dest, backup);
  try {
    renameSync(temp, dest);
  } catch (e) {
    if (existsSync(backup)) renameSync(backup, dest);
    throw e;
  }
  if (existsSync(backup)) rmSync(backup, { recursive: true, force: true });
} catch (e) {
  rmSync(temp, { recursive: true, force: true });
  console.error("擷取失敗，保留原快取。", String(e));
  process.exitCode = 1;
}

console.table([
  {
    來源: "TaiCOL V2",
    下載頁數: pages,
    下載筆數: records,
    狀態: process.exitCode ? "失敗，未發布新快取" : "成功更新快取",
  },
]);

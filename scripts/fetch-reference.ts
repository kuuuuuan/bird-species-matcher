/** Acquires one official/reference dataset, matches all candidates, and writes a per-taxon audit report. */
import { resolve } from "node:path";
import { writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  root,
  candidates,
  save,
  mergeAutomatic,
  argumentsOf,
} from "./automation-common";
import { referenceFile, sheetsFrom } from "./reference-files";
import {
  matchReferences,
  parseReferenceSheets,
  SOURCE_INFO,
  type ReferenceSource,
  type ReferenceResult,
  type ReferenceRow,
} from "../src/reference-traits";
import { toCsv } from "../src/export";
const source = argumentsOf("source") as ReferenceSource;
if (!["twbf", "avonet", "elton"].includes(source))
  throw Error("請設定 --source=twbf|avonet|elton");
const all = candidates();
if (!all.length) throw Error("請先完成 TaiCOL");
const configs = {
  twbf: {
    file: "data/reference/twbf-2026.xlsx",
    url: "https://www.bird.org.tw/sites/default/files/field/file/download/2026%20%E8%87%BA%E7%81%A3%E9%B3%A5%E9%A1%9E%E5%90%8D%E9%8C%84%20%280820%E4%BF%AE%E6%AD%A3%29_0.xlsx",
    min: 500,
  },
  avonet: {
    file: "data/reference/avonet.xlsx",
    url: async () => {
      const r = await fetch("https://api.figshare.com/v2/articles/16586228", {
        signal: AbortSignal.timeout(30000),
      });
      if (!r.ok) throw Error("Figshare HTTP " + r.status);
      const j = (await r.json()) as {
        version?: number;
        files?: { name: string; downloadUrl?: string; download_url?: string }[];
      };
      if (j.version !== 7)
        throw Error("AVONET 版本已變更，請確認新版本格式再下載");
      const f = j.files?.find((f) =>
        /supplementary dataset 1\.xlsx$/i.test(f.name),
      );
      if (!f)
        throw Error("Figshare 找不到 AVONET Supplementary dataset 1.xlsx");
      return f.downloadUrl ?? f.download_url ?? "";
    },
    min: 9000,
  },
  elton: {
    file: "data/reference/BirdFuncDat.txt",
    url: "https://www.esapubs.org/archive/ecol/E095/178/BirdFuncDat.txt",
    min: 9000,
  },
};
const config = configs[source];
try {
  let rows: ReferenceRow[] = [];
  const input = await referenceFile(config.file, config.url, (b) => {
    rows = parseReferenceSheets(
      source,
      sheetsFrom(
        b,
        config.file,
        source === "avonet" ? /^AVONET2[_ ]eBird$/i : undefined,
      ),
    );
    if (
      source === "elton" &&
      createHash("md5").update(b).digest("hex") !==
        "d6197b2cd90ca3ece0a7393abbf8b7fc"
    )
      console.warn(
        "EltonTraits 原始檔 MD5 不同；若為轉存 CSV/TSV，請核對版本與欄位。",
      );
    if (rows.length < config.min)
      throw Error("資料僅 " + rows.length + " 筆；不接受不完整資料集");
  });
  const results: Record<string, ReferenceResult> = matchReferences(
    source,
    rows,
    all,
  );
  const meta = {
    source,
    sourceUrl: SOURCE_INFO[source].url,
    citation: SOURCE_INFO[source].citation,
    sourceFile: input.path.split(/[\\/]/).pop(),
    fileSha256: createHash("sha256").update(input.bytes).digest("hex"),
    retrievedAt: new Date().toISOString(),
    rowCount: rows.length,
    origin: input.origin,
  };
  save("data/automatic/" + source + "-traits.json", { meta, records: results });
  save("data/automatic/" + source + "-run.json", {
    status: "success",
    ...meta,
  });
  mkdirSync(resolve(root, "data/automatic"), { recursive: true });
  writeFileSync(
    resolve(root, "data/automatic/" + source + "-report.csv"),
    toCsv({
      headers: [
        "Taxon ID",
        "學名",
        "狀態",
        "說明",
        "來源學名",
        "適用範圍",
        "原始臺灣代碼",
        "已取得欄位",
      ],
      rows: all.map((c) => {
        const r = results[c.taxonId];
        return [
          c.taxonId,
          c.scientificName,
          r.status,
          r.reason,
          r.source?.sourceScientificName ?? "",
          r.source?.scope ?? "",
          r.source?.raw ?? "",
          Object.keys(r.fields ?? {})
            .filter((k) => r.fields?.[k as keyof typeof r.fields]?.length)
            .join("；"),
        ];
      }),
    }),
  );
  mergeAutomatic();
  console.log(
    SOURCE_INFO[source].name,
    "原始資料列",
    rows.length,
    "來源",
    input.origin,
  );
  console.table(
    ["matched", "no_match", "ambiguous", "no_data"].map((status) => ({
      狀態: status,
      數量: Object.values(results).filter((r) => r.status === status).length,
    })),
  );
} catch (e) {
  console.error(
    SOURCE_INFO[source].name + " 未完成，保留已驗證的舊成果。",
    String(e),
    "可由 " + SOURCE_INFO[source].url + " 下載檔案並使用 --file=路徑",
  );
  save("data/automatic/" + source + "-run.json", {
    status: "failed",
    checkedAt: new Date().toISOString(),
    sourceUrl: SOURCE_INFO[source].url,
    reason: String(e),
  });
  process.exitCode = 2;
}

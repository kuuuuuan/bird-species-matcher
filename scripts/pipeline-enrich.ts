/**
 * Executes the automated enrichment pipeline for MOA, TBIA,
 * supplementary media, dataset merging, and result exporting,
 * while allowing independent processing stages to continue
 * when an external data source fails.
 */

import { spawnSync } from "node:child_process";
let failure = false;
const stages: {
  階段: string;
  狀態: string;
  秒數: number;
  結束碼: number | null;
}[] = [];
for (const script of [
  "fetch:twbf",
  "crawl:moa",
  "fetch:avonet",
  "fetch:elton",
  "fetch:tbia",
  "fetch:media",
  "merge:automatic",
  "export",
  "report:coverage",
]) {
  const start = Date.now();
  const r = spawnSync(
    process.platform === "win32" ? "npm.cmd" : "npm",
    ["run", script],
    { stdio: "inherit", shell: process.platform === "win32" },
  );
  stages.push({
    階段: script,
    狀態: r.status === 0 ? "成功" : "未完成",
    秒數: (Date.now() - start) / 1000,
    結束碼: r.status,
  });
  if (r.status !== 0) {
    failure = true;
    console.warn(script + " 未完成，保留可取得資料並繼續其他來源。");
  }
}
if (failure) process.exitCode = 2;

console.table(stages);

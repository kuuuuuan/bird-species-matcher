/** Reports per-taxon and per-field ecology coverage without counting unknown values as filled. */
import { candidates, dataset, root, read, save } from "./automation-common";
import { ECOLOGY_FIELDS, type EcologyField } from "../src/types";
import { ECOLOGY_LABELS } from "../src/merge-ecology";
import { toCsv } from "../src/export";
import { resolve } from "node:path";
import { writeFileSync, mkdirSync } from "node:fs";
import type { ReferenceResult } from "../src/reference-traits";
const all = candidates(),
  allItems = dataset().items;
const required: EcologyField[] = [
  "habitat",
  "residency",
  "abundance",
  "elevation",
  "features",
  "diet",
  "behavior",
];
const states = Object.fromEntries(
  ["twbf", "avonet", "elton"].map((k) => [
    k,
    read<{ records: Record<string, ReferenceResult> }>(
      "data/automatic/" + k + "-traits.json",
      { records: {} },
    ).records,
  ]),
);
const runs = Object.fromEntries(
  ["twbf", "avonet", "elton"].map((k) => [
    k,
    read<{ status: string }>("data/automatic/" + k + "-run.json", {
      status: "not_checked",
    }),
  ]),
);
const rows = all.map((c) => {
  const fields = Object.fromEntries(
    ECOLOGY_FIELDS.map((k) => [
      k,
      {
        values: c.ecology?.[k] ?? [],
        source: c.ecology?.fieldSources?.[k] ?? null,
      },
    ]),
  );
  const missing = required.filter(
    (k) => !c.ecology?.[k]?.length || !c.ecology?.fieldSources?.[k],
  );
  const status = (key: string) =>
    states[key]?.[c.taxonId]?.scientificName === c.scientificName
      ? states[key][c.taxonId].status
      : runs[key]?.status === "failed"
        ? "source_failed"
        : "not_checked";
  return {
    taxonId: c.taxonId,
    commonName: c.commonName,
    scientificName: c.scientificName,
    moa: c.moaStatus ?? "not_checked",
    twbf: status("twbf"),
    avonet: status("avonet"),
    elton: status("elton"),
    filled: required.length - missing.length,
    missing,
    fields,
  };
});
const summary = ECOLOGY_FIELDS.map((field) => ({
  field,
  label: ECOLOGY_LABELS[field],
  covered: rows.filter(
    (r) => r.fields[field].values.length && r.fields[field].source,
  ).length,
  total: all.length,
}));
const unmatched = allItems
  .filter((i) => !i.candidates.length)
  .map((i) => ({ name: i.originalName, status: i.candidateStatus }));
mkdirSync(resolve(root, "data/automatic"), { recursive: true });
save("data/automatic/coverage.json", {
  generatedAt: new Date().toISOString(),
  total: all.length,
  sourceRuns: runs,
  required,
  summary,
  unmatched,
  rows,
});
writeFileSync(
  resolve(root, "data/automatic/coverage.csv"),
  toCsv({
    headers: [
      "Taxon ID",
      "中文名",
      "學名",
      "MOA",
      "TWBF",
      "AVONET",
      "EltonTraits",
      "核心欄位已取得",
      "缺少欄位",
      ...ECOLOGY_FIELDS.flatMap((k) => [
        ECOLOGY_LABELS[k],
        ECOLOGY_LABELS[k] + "來源",
        ECOLOGY_LABELS[k] + "適用範圍",
      ]),
    ],
    rows: [
      ...rows.map((r) => [
        r.taxonId,
        r.commonName,
        r.scientificName,
        r.moa,
        r.twbf,
        r.avonet,
        r.elton,
        String(r.filled) + "/" + required.length,
        r.missing.map((k) => ECOLOGY_LABELS[k]).join("；"),
        ...ECOLOGY_FIELDS.flatMap((k) => [
          r.fields[k].values.join("；"),
          r.fields[k].source?.sourceUrl ?? "",
          r.fields[k].source?.scope ?? "",
        ]),
      ]),
      ...unmatched.map((r) => [
        "",
        r.name,
        "",
        "",
        r.status,
        "",
        "",
        "0/" + required.length,
        "無學名候選",
        ...ECOLOGY_FIELDS.flatMap(() => ["", "", ""]),
      ]),
    ],
  }),
);
console.table(
  summary.map((r) => ({ 欄位: r.label, 有資料: r.covered, 候選: r.total })),
);
console.log(
  "核心欄位齊全",
  rows.filter((r) => !r.missing.length).length,
  "/",
  rows.length,
  "；無學名候選",
  unmatched.length,
);

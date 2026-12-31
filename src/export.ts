/**
 * Generates complete candidate tables, compact review sheets,
 * observation-level records, UTF-8 CSV files, and printable
 * HTML documents for species verification.
 */
import {
  normalizeBirdName,
  resolveCandidate,
  needsReview,
  reviewStatus,
  REVIEW_LABELS,
  manualName,
} from "./catalog";
import { endemicLabel, nativeLabel, rankLabel } from "./ecology";
import {
  imageChoice,
  audioChoice,
  observationSource,
  groupSource,
} from "./sources";
import { ECOLOGY_FIELDS } from "./types";
import { ECOLOGY_LABELS } from "./merge-ecology";
import type { BirdItem, Candidate, SpeciesSelections } from "./types";

export type ExportTable = { headers: string[]; rows: string[][] };
const s = (v: unknown) => (v == null ? "" : String(v));
const joined = (v?: string[]) => v?.join("；") ?? "";
const csvCell = (v: string) =>
  '"' + (/^[=+\-@\t\r\n]/.test(v) ? "'" + v : v).replace(/"/g, '""') + '"';
export function toCsv(table: ExportTable) {
  return (
    "\ufeff" +
    [table.headers, ...table.rows]
      .map((row) => row.map(csvCell).join(","))
      .join("\r\n")
  );
}
export type ExportScope = "all" | "pending" | "ambiguous";
export function candidateTable(
  items: BirdItem[],
  selections: SpeciesSelections,
  scope: ExportScope | boolean = "all",
): ExportTable {
  const routes = [
    ...new Set(items.flatMap((i) => Object.keys(i.routeCounts))),
  ].sort();
  const headers = [
    "審核ID",
    "原觀測名",
    "候選序號",
    "候選數",
    "審核狀態",
    "人工確認（勾選）",
    "備註",
    "觀測筆數（同名候選共用，不可加總）",
    ...routes.map((r) => "路線：" + r),
    "候選中文名",
    "學名",
    "分類階層",
    "TaiCOL Taxon ID",
    "Name ID",
    "界",
    "門",
    "綱",
    "目",
    "科",
    "屬",
    "種",
    "別名",
    "同物異名",
    "特有性",
    "原生性",
    "法定保育",
    "臺灣紅皮書",
    "IUCN紅皮書",
    "六大生態類群",
    "棲地標籤",
    "常見程度（來源描述）",
    "遷留型態",
    "海拔",
    "形態",
    "食性",
    "行為",
    "生態摘要",
    "生態來源學名",
    "來源適用範圍",
    "生態資料來源",
    "TaiEOL API 鳥聲",
    "農業部選錄鳥聲（第三方）",
    "原有鳥聲",
    "TaiCOL來源",
    "照片來源",
    "亞種",
    "生態取得方式",
    "農業部爬蟲狀態",
    "TBIA API 狀態",
    "TBIA媒體來源與授權",
    "人工填寫學名",
    "人工填寫時間",
    "原始觀測來源",
    "生態類群來源",
    "圖片資料庫",
    "實際鳥鳴資料庫",
    "播放錄音來源",
    "圖片授權",
    "播放錄音授權",
    ...ECOLOGY_FIELDS.flatMap((k) => [
      ECOLOGY_LABELS[k] + "（整合）",
      ECOLOGY_LABELS[k] + "來源",
      ECOLOGY_LABELS[k] + "來源學名",
      ECOLOGY_LABELS[k] + "適用範圍",
      ECOLOGY_LABELS[k] + "原始代碼",
    ]),
  ];
  const rows: string[][] = [];
  for (const i of items) {
    if ((scope === true || scope === "ambiguous") && i.candidates.length <= 1)
      continue;
    if (scope === "pending" && !needsReview(i, selections)) continue;
    const manual = manualName(i, selections);
    const chosen = selections.records[i.reviewId];
    const selected = resolveCandidate(i, chosen?.taxonId);
    const list: (Candidate | undefined)[] = i.candidates.length
      ? i.candidates
      : [undefined];
    list.forEach((c, n) => {
      const t = c?.taxon,
        e = c?.ecology;
      const status = !c
        ? REVIEW_LABELS[reviewStatus(i, selections)]
        : i.candidates.length === 1
          ? "唯一候選（未經人工確認）"
          : !selected
            ? "待人工確認"
            : selected.taxonId === c.taxonId
              ? "已人工確認"
              : "其他候選";
      const photo = c ? imageChoice(c) : undefined,
        audio = c ? audioChoice(c) : undefined;
      rows.push([
        i.reviewId,
        i.originalName,
        c ? s(n + 1) : "",
        s(i.candidates.length),
        status,
        "",
        "",
        s(i.totalCount),
        ...routes.map((r) => s(i.routeCounts[r] ?? 0)),
        c?.commonName ?? "",
        c?.scientificName ?? "",
        c ? rankLabel(c.rank) : "",
        c?.taxonId ?? "",
        s(t?.nameId),
        ...[
          "Kingdom",
          "Phylum",
          "Class",
          "Order",
          "Family",
          "Genus",
          "Species",
        ].map((k) => t?.taxonomy[k] ?? ""),
        t?.alternativeNames ?? "",
        t?.synonyms ?? "",
        c ? endemicLabel(c) : "",
        c ? nativeLabel(c) : "",
        s(t?.protected),
        s(t?.redlist),
        s(t?.iucn),
        c?.ecoGroup ?? "",
        joined(e?.habitat),
        joined(e?.abundance),
        joined(e?.residency),
        joined(e?.elevation),
        joined(e?.features),
        joined(e?.diet),
        joined(e?.behavior),
        e?.description ?? "",
        e?.fieldSources
          ? [
              ...new Set(
                Object.values(e.fieldSources).map(
                  (v) => v.sourceScientificName,
                ),
              ),
            ].join("；")
          : (e?.sourceScientificName ?? ""),
        e?.scope ?? "",
        e?.fieldSources
          ? [
              ...new Set(Object.values(e.fieldSources).map((v) => v.sourceUrl)),
            ].join("；")
          : (e?.sourceUrl ?? ""),
        c?.officialAudio?.pageUrl ?? "",
        joined(e?.soundLinks.map((a) => a.url)),
        c?.audio?.pageUrl ?? "",
        c?.sourceUrl ?? "",
        photo?.asset?.pageUrl ?? "",
        t?.taxonomy.Subspecies ?? "",
        e?.method ?? "",
        c?.moaStatus ?? "",
        c?.tbiaStatus ?? "",
        joined(
          c?.tbiaMedia?.map((m) =>
            [m.kind, m.partner, m.license, m.pageUrl].join(" / "),
          ),
        ),
        manual?.scientificName ?? "",
        manual?.enteredAt ?? "",
        observationSource.label,
        c?.ecoGroup ? groupSource(c).label : "",
        photo?.source.label ?? "",
        audio?.source.label ?? "",
        audio?.asset?.pageUrl ?? "",
        photo?.asset?.license ?? "",
        audio?.asset?.license ?? "",
        ...ECOLOGY_FIELDS.flatMap((k) => [
          joined(e?.[k]),
          e?.fieldSources?.[k]?.sourceUrl ?? "",
          e?.fieldSources?.[k]?.sourceScientificName ?? "",
          e?.fieldSources?.[k]?.scope ?? "",
          e?.fieldSources?.[k]?.raw ?? "",
        ]),
      ]);
    });
  }
  return { headers, rows };
}
export function reviewTable(
  items: BirdItem[],
  selections: SpeciesSelections,
  scope: ExportScope | boolean = "all",
): ExportTable {
  const full = candidateTable(items, selections, scope);
  const columns = [
    "原觀測名",
    "候選序號",
    "候選數",
    "觀測筆數（同名候選共用，不可加總）",
    "候選中文名",
    "學名",
    "分類階層",
    "TaiCOL Taxon ID",
    "審核狀態",
    "人工填寫學名",
    "人工確認（勾選）",
    "備註",
  ];
  const ix = columns.map((c) => full.headers.indexOf(c));
  return { headers: columns, rows: full.rows.map((r) => ix.map((i) => r[i])) };
}
export function observationTable(
  source: Record<string, string>[],
  items: BirdItem[],
  selections: SpeciesSelections,
): ExportTable {
  const headers = Object.keys(source[0] ?? {});
  const index = new Map(
    items.flatMap(
      (i) =>
        [
          [i.originalName, i],
          [i.normalizedName, i],
        ] as [string, BirdItem][],
    ),
  );
  return {
    headers: [
      ...headers,
      "是否已審核",
      "審核時間",
      "明確名稱",
      "正確學名",
      "TaiCOL Taxon ID",
      "比對狀態",
      "人工填寫學名",
      "人工填寫時間",
      "原始觀測來源",
    ],
    rows: source.map((row) => {
      const name = row["鳥種"]?.trim() ?? "",
        i = index.get(name) || index.get(normalizeBirdName(name));
      const choice = i ? selections.records[i.reviewId] : undefined;
      const c = i ? resolveCandidate(i, choice?.taxonId) : null;
      const confirmed = !!(i && reviewStatus(i, selections) === "confirmed");
      const manual = i ? manualName(i, selections) : undefined;
      return [
        ...headers.map((h) => row[h] ?? ""),
        confirmed ? "是" : "否",
        confirmed ? choice!.selectedAt : "",
        c?.commonName ?? "",
        c?.scientificName ?? "",
        c?.taxonId ?? "",
        i ? REVIEW_LABELS[reviewStatus(i, selections)] : "查無對應觀測名",
        manual?.scientificName ?? "",
        manual?.enteredAt ?? "",
        observationSource.label,
      ];
    }),
  };
}
const esc = (v: string) =>
  v.replace(
    /[&<>"']/g,
    (m) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        m
      ]!,
  );
export function printHtml(table: ExportTable, title: string): string {
  return (
    '<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><title>' +
    esc(title) +
    "</title><style>body{font:13px Arial,sans-serif;margin:24px;color:#202a25}table{border-collapse:collapse;width:100%}td,th{border:1px solid #a3ada5;padding:7px;text-align:left;vertical-align:top}th{background:#eef2ed}tr{break-inside:avoid}thead{display:table-header-group}td:nth-last-child(-n+2){min-width:65px}button{padding:8px 16px}@page{size:A4 landscape;margin:10mm}@media print{button{display:none}body{margin:0;font-size:10px}}</style><h1>" +
    esc(title) +
    '</h1><p>每列為一個候選；同一觀測名的筆數不可相加。請在人工確認欄勾選並填寫備註；查無符合鳥種請填寫人工學名欄。人工填寫不等於 TaiCOL 驗證。</p><button onclick="window.print()">列印／另存 PDF</button><table><thead><tr>' +
    table.headers.map((h) => "<th>" + esc(h) + "</th>").join("") +
    "</tr></thead><tbody>" +
    table.rows
      .map(
        (r) =>
          "<tr>" +
          r
            .map(
              (v, i) =>
                "<td>" +
                (table.headers[i] === "人工確認（勾選）" ? "□" : esc(v)) +
                "</td>",
            )
            .join("") +
          "</tr>",
      )
      .join("") +
    "</tbody></table></html>"
  );
}

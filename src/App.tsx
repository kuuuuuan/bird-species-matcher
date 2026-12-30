/**
 * Implements the bird species review and ecological catalog interface,
 * including source-linked data fields, independent scrolling, dynamic
 * filters, human verification, and result exporting.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { loadSelections, saveSelections } from "./storage";
import {
  catalogStats,
  manualName,
  resolveCandidate,
  reviewStatus,
  REVIEW_LABELS,
  type ReviewStatus,
} from "./catalog";
import {
  candidateTable,
  observationTable,
  printHtml,
  reviewTable,
  toCsv,
} from "./export";
import {
  FILTER_LABELS,
  filterOptions,
  filterValues,
  endemicLabel,
  nativeLabel,
  rankLabel,
  type FilterKey,
} from "./ecology";
import {
  audioChoice,
  imageChoice,
  taxonomySource,
  ecologySource,
  groupSource,
  observationSource,
  type Source,
} from "./sources";
import { BRANDING } from "./branding";
import type {
  BirdItem,
  Candidate,
  MediaAsset,
  SpeciesSelections,
  TbiaMediaLink,
} from "./types";

interface Dataset {
  rows: Record<string, string>[];
  items: BirdItem[];
}
const external = { target: "_blank", rel: "noopener noreferrer" } as const;
const shown = (v: string | undefined | null): v is string =>
  !!v?.trim() && !["未提供", "其他／未歸類", "未歸類"].includes(v);
const statusText: Record<ReviewStatus, string> = {
  ...REVIEW_LABELS,
  not_found: "查無符合鳥種",
  fetch_failed: "API 查詢失敗",
};
const printTitle = (mode: "all" | "pending") =>
  mode === "pending" ? "待人工確認審核表" : "全部鳥種審核表";

function Attribution({ source }: { source: Source }) {
  return (
    <small className="field-source">
      來源：
      {source.url ? (
        <a href={source.url} {...external}>
          {source.label} ↗
        </a>
      ) : (
        source.label
      )}
    </small>
  );
}
function MediaCredit({ asset, source }: { asset: MediaAsset; source: Source }) {
  return (
    <div className="media-credit">
      <Attribution source={source} />
      {asset.artist && (
        <span>
          {asset.artist.startsWith("來源提供單位：")
            ? asset.artist
            : "作者：" + asset.artist}
        </span>
      )}
      {asset.license &&
        (asset.licenseUrl ? (
          <a href={asset.licenseUrl} {...external}>
            授權：{asset.license}
          </a>
        ) : (
          <span>授權：{asset.license}</span>
        ))}
    </div>
  );
}
function BirdImagePlaceholder() {
  return (
    <div
      className="image-frame image-placeholder"
      role="img"
      aria-label="暫無鳥類照片"
    >
      <span aria-hidden="true">?</span>
    </div>
  );
}
function BirdImage({
  asset,
  source,
  subspecies,
}: {
  asset: MediaAsset;
  source: Source;
  subspecies: boolean;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [asset.url]);
  if (failed) return <BirdImagePlaceholder />;
  return (
    <>
      <div className="image-frame">
        <img
          className="bird-image"
          src={asset.url}
          alt={asset.title || "鳥類照片"}
          loading="lazy"
          onError={() => setFailed(true)}
        />
      </div>
      <MediaCredit asset={asset} source={source} />
      {subspecies && (
        <small className="scope-note">
          照片可能為種層級參考，不可單憑照片判定亞種。
        </small>
      )}
    </>
  );
}
function download(
  filename: string,
  content: string,
  type = "text/csv;charset=utf-8",
) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function Tags({ values }: { values: string[] }) {
  return values.length ? (
    <div className="tags">
      {[...new Set(values)].map((v) => (
        <span key={v}>{v}</span>
      ))}
    </div>
  ) : null;
}
interface Fact {
  label: string;
  value: string;
  source: Source;
}
function Facts({ facts }: { facts: Fact[] }) {
  return facts.length ? (
    <dl className="fact-grid">
      {facts.map((f) => (
        <div key={f.label}>
          <dt>{f.label}</dt>
          <dd>{f.value}</dd>
          <Attribution source={f.source} />
        </div>
      ))}
    </dl>
  ) : null;
}
function TbiaLinks({ links }: { links: TbiaMediaLink[] }) {
  return links.length ? (
    <details>
      <summary>TBIA 原始來源（{links.length}）</summary>
      {links.map((m, i) => (
        <p className="sound-link" key={m.url + i}>
          <a href={m.pageUrl} {...external}>
            {m.partner || "資料提供單位"} ↗
          </a>
          <small>
            {[m.dataset, m.license, m.note].filter(Boolean).join("；")}
          </small>
          <Attribution
            source={{
              label: "TBIA · " + (m.partner || "出現紀錄"),
              url: m.pageUrl,
            }}
          />
        </p>
      ))}
    </details>
  ) : null;
}
function BirdCard({
  candidate: c,
  selected,
  manual,
  matching,
  onChoose,
  onClear,
}: {
  candidate: Candidate;
  selected: boolean;
  manual: boolean;
  matching: boolean;
  onChoose: () => void;
  onClear: () => void;
}) {
  const t = c.taxon,
    e = c.ecology,
    photo = imageChoice(c),
    audio = audioChoice(c);
  const tax = taxonomySource(c),
    eco = ecologySource(c);
  const facts: Fact[] = [
    { label: "特有性", value: endemicLabel(c), source: tax },
    { label: "原生性", value: nativeLabel(c), source: tax },
    {
      label: "保育等級",
      value: t?.protected ? "第 " + t.protected + " 級" : "",
      source: tax,
    },
    { label: "臺灣紅皮書", value: t?.redlist ?? "", source: tax },
    { label: "IUCN 紅皮書", value: t?.iucn ?? "", source: tax },
    { label: "生態類群", value: c.ecoGroup ?? "", source: groupSource(c) },
  ].filter((f) => shown(f.value));
  const taxonomy: Fact[] = [
    ...Object.entries({
      Kingdom: "界",
      Phylum: "門",
      Class: "綱",
      Order: "目",
      Family: "科",
      Genus: "屬",
      Species: "種",
      Subspecies: "亞種",
    })
      .filter(([k]) => k !== "Subspecies" || c.rank === "Subspecies")
      .map(([k, label]) => ({
        label,
        value: t?.taxonomy[k] ?? "",
        source: tax,
      })),
    {
      label: "標準中文名",
      value: t?.officialName || c.commonName,
      source: tax,
    },
    { label: "中文別名", value: t?.alternativeNames ?? "", source: tax },
    { label: "同物異名", value: t?.synonyms ?? "", source: tax },
    { label: "Taxon ID", value: c.taxonId, source: tax },
    {
      label: "Name ID",
      value: t?.nameId != null ? String(t.nameId) : "",
      source: tax,
    },
  ].filter((f) => shown(f.value));
  const ecologyFields: { label: string; values: string[] }[] = e
    ? [
        { label: "棲地", values: e.habitat },
        { label: "遷留型態", values: e.residency },
        { label: "在臺常見程度（文獻）", values: e.abundance },
        { label: "食性", values: e.diet },
        { label: "海拔", values: e.elevation },
        { label: "行為", values: e.behavior },
        { label: "形態", values: e.features },
      ]
        .map((f) => ({ ...f, values: (f.values ?? []).filter(shown) }))
        .filter((f) => f.values.length)
    : [];
  const environment = (t?.environments ?? []).filter(shown);
  const audioLinks = (e?.soundLinks ?? []).filter((a) => a.url);
  const tbiaImages = (c.tbiaMedia ?? []).filter(
    (m) => m.kind === "image" && m.pageUrl,
  );
  const tbiaAudio = (c.tbiaMedia ?? []).filter(
    (m) => m.kind === "audio" && m.pageUrl,
  );
  return (
    <article className={"candidate-card" + (selected ? " selected" : "")}>
      {photo.asset ? (
        <BirdImage
          asset={photo.asset}
          source={photo.source}
          subspecies={c.rank === "Subspecies"}
        />
      ) : (
        <BirdImagePlaceholder />
      )}
      <div className="card-content">
        <div className="candidate-copy">
          <div>
            <h2>{c.commonName}</h2>
            <Attribution source={tax} />
          </div>
          <div>
            <em>{c.scientificName}</em>
            <Attribution source={tax} />
          </div>
          {(c.rank || c.family) && (
            <div>
              <small>
                {[c.rank ? rankLabel(c.rank) : "", c.family]
                  .filter(Boolean)
                  .join(" · ")}
              </small>
              <Attribution source={tax} />
            </div>
          )}
          <div className="tags">
            {matching && <span className="match-tag">符合目前篩選</span>}
            {selected && <span>{manual ? "人工已確認" : "唯一候選"}</span>}
          </div>
        </div>
        {manual && (
          <div className="choice-actions">
            <button
              className={selected ? "secondary" : "primary"}
              onClick={selected ? onClear : onChoose}
            >
              {selected ? "取消確認" : "確認此候選"}
            </button>
          </div>
        )}
        <Facts facts={facts} />
        {e && (ecologyFields.length > 0 || shown(e.description)) && (
          <>
            <h3>生態與棲息</h3>
            {shown(e.description) && (
              <div>
                <p className="description">{e.description}</p>
                <Attribution source={eco} />
              </div>
            )}
            <div className="ecology-fields">
              {ecologyFields.map((f) => (
                <div key={f.label}>
                  <strong>{f.label}</strong>
                  <Tags values={f.values} />
                  <Attribution source={eco} />
                </div>
              ))}
            </div>
            {(e.sourceScientificName || e.scope) && (
              <div className="source-note">
                來源學名與適用範圍：
                {[e.sourceScientificName, e.scope].filter(Boolean).join("；")}
                <Attribution source={eco} />
              </div>
            )}
          </>
        )}
        {(taxonomy.length > 0 || environment.length > 0) && (
          <details>
            <summary>分類階層、別名與其他特徵</summary>
            <Facts facts={taxonomy} />
            {environment.length > 0 && (
              <div>
                <strong>環境類型</strong>
                <Tags values={environment} />
                <Attribution source={tax} />
              </div>
            )}
          </details>
        )}
        {tbiaImages.length > 0 && (
          <>
            <h3>圖片來源</h3>
            <TbiaLinks links={tbiaImages} />
          </>
        )}
        {(audio.asset || audioLinks.length > 0 || tbiaAudio.length > 0) && (
          <>
            <h3>鳥鳴與錄音</h3>
            {audio.asset && (
              <>
                <audio controls preload="none" src={audio.asset.url} />
                <MediaCredit asset={audio.asset} source={audio.source} />
                {c.rank === "Subspecies" && !c.officialAudio && (
                  <small className="scope-note">錄音可能僅核對至種層級。</small>
                )}
              </>
            )}
            <TbiaLinks links={tbiaAudio} />
            {audioLinks.map((a) => (
              <div className="sound-link" key={a.url}>
                <a href={a.url} {...external}>
                  {a.title} ↗
                </a>
                <small>{a.note}</small>
                <Attribution source={eco} />
              </div>
            ))}
          </>
        )}
      </div>
    </article>
  );
}
function ManualNameForm({
  initial,
  onSave,
}: {
  initial: string;
  onSave: (name: string) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <form
      className="manual-name-form"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(value.trim());
      }}
    >
      <label htmlFor="manual-name">人工填寫學名（尚未經 TaiCOL 驗證）</label>
      <div>
        <input
          id="manual-name"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="例如 Genus species"
          maxLength={160}
        />
        <button type="submit" className="primary">
          儲存學名
        </button>
      </div>
      {initial && (
        <small className="source-note">
          已儲存：{initial} · 人工填寫；仍待名稱驗證，不會產生 Taxon ID。
        </small>
      )}
    </form>
  );
}
export default function App() {
  const [dataset, setDataset] = useState<Dataset | null>(null),
    [loadError, setLoadError] = useState("");
  const [selections, setSelections] =
    useState<SpeciesSelections>(loadSelections);
  const [selectedId, setSelectedId] = useState(""),
    [search, setSearch] = useState(""),
    [filters, setFilters] = useState<Partial<Record<FilterKey, string>>>({}),
    [route, setRoute] = useState(""),
    [review, setReview] = useState<ReviewStatus | "">(""),
    [printMode, setPrintMode] = useState<"all" | "pending" | null>(null),
    [expanded, setExpanded] = useState(false);
  const detailRef = useRef<HTMLElement>(null);
  useEffect(() => {
    fetch(import.meta.env.BASE_URL + "data/birds.json")
      .then((r) => {
        if (!r.ok) throw Error("資料載入失敗 " + r.status);
        return r.json();
      })
      .then((d: Dataset) => {
        setDataset(d);
        setSelectedId(d.items[0]?.reviewId ?? "");
      })
      .catch((e) => setLoadError(e.message));
  }, []);
  useEffect(() => {
    try {
      saveSelections(selections);
    } catch {
      /* private windows may disable localStorage */
    }
  }, [selections]);
  const items = useMemo(() => dataset?.items ?? [], [dataset]);
  const options = useMemo(
    () => filterOptions(items.flatMap((i) => i.candidates)),
    [items],
  );
  const availableKeys = (Object.keys(FILTER_LABELS) as FilterKey[]).filter(
    (k) => options[k].length > 0,
  );
  const routes = [
    ...new Set(items.flatMap((i) => Object.keys(i.routeCounts))),
  ].sort();
  const hasFilters = Object.values(filters).some(Boolean);
  function candidateMatches(c: Candidate) {
    return Object.entries(filters).every(
      ([k, v]) => !v || filterValues(c, k as FilterKey).includes(v),
    );
  }
  const filtered = items.filter((i) => {
    const text = [
      i.originalName,
      i.normalizedName,
      manualName(i, selections)?.scientificName ?? "",
      ...i.candidates.flatMap((c) => [
        c.commonName,
        c.scientificName,
        c.taxonId,
        c.taxon?.alternativeNames ?? "",
        c.taxon?.synonyms ?? "",
      ]),
    ]
      .join(" ")
      .replace(/臺/g, "台")
      .toLowerCase();
    return (
      text.includes(search.trim().replace(/臺/g, "台").toLowerCase()) &&
      (!route || i.routeCounts[route] > 0) &&
      (!review || reviewStatus(i, selections) === review) &&
      (!hasFilters || i.candidates.some(candidateMatches))
    );
  });
  const item = filtered.find((i) => i.reviewId === selectedId) || filtered[0];
  useEffect(() => {
    detailRef.current?.scrollTo({ top: 0 });
  }, [item?.reviewId]);
  const resolved = item
    ? resolveCandidate(item, selections.records[item.reviewId]?.taxonId)
    : null;
  function choose(i: BirdItem, c: Candidate) {
    setSelections((v) => ({
      ...v,
      records: {
        ...v.records,
        [i.reviewId]: {
          taxonId: c.taxonId,
          selectedAt: new Date().toISOString(),
        },
      },
    }));
  }
  function clear(i: BirdItem) {
    setSelections((v) => {
      const records = { ...v.records };
      delete records[i.reviewId];
      return { ...v, records };
    });
  }
  function saveManual(i: BirdItem, name: string) {
    setSelections((v) => {
      const manualNames = { ...v.manualNames };
      if (name)
        manualNames[i.reviewId] = {
          scientificName: name,
          enteredAt: new Date().toISOString(),
        };
      else delete manualNames[i.reviewId];
      return { ...v, manualNames };
    });
  }
  function exportCandidates(mode: "all" | "pending") {
    download(
      mode === "pending"
        ? "birds-pending-candidates.csv"
        : "birds-all-candidates.csv",
      toCsv(candidateTable(items, selections, mode)),
    );
  }
  function exportPrint(mode: "all" | "pending") {
    download(
      "birds-" + mode + "-review-print.html",
      printHtml(reviewTable(items, selections, mode), printTitle(mode)),
      "text/html;charset=utf-8",
    );
  }
  const printData = printMode
    ? reviewTable(items, selections, printMode)
    : null;
  const stats = catalogStats(items, selections);
  if (loadError)
    return (
      <main className="error-state">
        <h1>鳥類資料</h1>
        <p>{loadError}</p>
        <p>請先執行 npm run pipeline。</p>
      </main>
    );
  if (!dataset) return <main className="loading">正在載入鳥類資料…</main>;
  return (
    <main className={"app" + (printMode ? " print-mode" : "")}>
      <header className="topbar">
        <div className="brand">
          {BRANDING.logoFile ? (
            <img
              className="brand-logo"
              src={import.meta.env.BASE_URL + BRANDING.logoFile}
              alt={BRANDING.title}
            />
          ) : (
            <span className="brand-mark">{BRANDING.fallbackMark}</span>
          )}
          <div>
            <strong>{BRANDING.title}</strong>
            <small>{BRANDING.subtitle}</small>
          </div>
        </div>
        <div className="header-actions">
          <button className="primary" onClick={() => exportCandidates("all")}>
            全部鳥種 CSV
          </button>
          <button
            className="secondary"
            onClick={() => exportCandidates("pending")}
          >
            待人工確認 CSV
          </button>
          <button className="secondary" onClick={() => setPrintMode("pending")}>
            列印／審核表
          </button>
          <button
            className="secondary"
            onClick={() =>
              download(
                "birds-reviewed.csv",
                toCsv(observationTable(dataset.rows, items, selections)),
              )
            }
          >
            觀測紀錄 CSV
          </button>
        </div>
      </header>
      {!printMode && (
        <div className="dataset-stats" aria-label="資料統計">
          <span>
            原始名稱{" "}
            <b>
              {
                new Set(
                  dataset.rows
                    .map((row) => row["鳥種"]?.trim())
                    .filter(Boolean),
                ).size
              }
            </b>
          </span>
          <span>
            整理後鳥名 <b>{stats.observed}</b>
          </span>
          <span>
            候選分類群 <b>{stats.taxa}</b>
          </span>
          <span>
            唯一候選 <b>{stats.unique}</b>
          </span>
          <span>
            待人工確認 <b>{stats.pending}</b>
          </span>
          <span>
            已人工確認 <b>{stats.confirmed}</b>
          </span>
          <span>
            查無符合鳥種 <b>{stats.not_found}</b>
          </span>
          <span>
            API 失敗 <b>{stats.fetch_failed}</b>
          </span>
        </div>
      )}
      {printMode && printData ? (
        <section className="print-view">
          <div className="print-tools">
            <button className="secondary" onClick={() => setPrintMode(null)}>
              返回圖鑑
            </button>
            <button
              className={printMode === "pending" ? "primary" : "secondary"}
              onClick={() => setPrintMode("pending")}
            >
              待人工確認
            </button>
            <button
              className={printMode === "all" ? "primary" : "secondary"}
              onClick={() => setPrintMode("all")}
            >
              全部鳥種
            </button>
            <button className="primary" onClick={() => window.print()}>
              列印／另存 PDF
            </button>
            <button
              className="secondary"
              onClick={() => exportPrint(printMode)}
            >
              下載離線審核 HTML
            </button>
            <button
              className="secondary"
              onClick={() =>
                download(
                  "birds-" + printMode + "-review-compact.csv",
                  toCsv(printData),
                )
              }
            >
              精簡審核 CSV
            </button>
            <button
              className="secondary"
              onClick={() =>
                download(
                  "birds-selections.json",
                  JSON.stringify(selections, null, 2),
                  "application/json",
                )
              }
            >
              備份選擇 JSON
            </button>
          </div>
          <h1>{printTitle(printMode)}</h1>
          <p>
            每列為候選或待補查鳥名；同一名稱的觀測筆數為共用數字，不可相加。查無學名者請填寫人工學名欄。人工填寫不等於
            TaiCOL 驗證。
          </p>
          <div className="table-scroll">
            <table className="review-table">
              <thead>
                <tr>
                  {printData.headers.map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {printData.rows.map((r, i) => (
                  <tr key={i}>
                    {r.map((v, j) => (
                      <td key={j}>
                        {printData.headers[j] === "人工確認（勾選）" ? "□" : v}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {printData.rows.length === 0 && <p>目前沒有待人工確認資料。</p>}
        </section>
      ) : (
        <div className="catalog-layout">
          <aside className="bird-list">
            <div className="list-heading">
              <h2>調查鳥名</h2>
              <span>
                {filtered.length}/{items.length}
              </span>
            </div>
            <div className="filter-panel">
              <input
                aria-label="搜尋鳥類"
                placeholder="搜尋中文、學名、別名"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <label>
                樣線
                <select
                  value={route}
                  onChange={(e) => setRoute(e.target.value)}
                >
                  <option value="">全部樣線</option>
                  {routes.map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
              <label>
                比對狀態
                <select
                  value={review}
                  onChange={(e) =>
                    setReview(e.target.value as ReviewStatus | "")
                  }
                >
                  <option value="">全部</option>
                  {(
                    [
                      "pending",
                      "unique",
                      "confirmed",
                      "not_found",
                      "fetch_failed",
                    ] as ReviewStatus[]
                  ).map((k) => (
                    <option key={k} value={k}>
                      {statusText[k]}（{stats[k]}）
                    </option>
                  ))}
                </select>
              </label>
              {availableKeys
                .filter((k, i) => expanded || i < 7 || filters[k])
                .map((k) => (
                  <label key={k}>
                    {FILTER_LABELS[k]}
                    {k === "abundance" && (
                      <small className="source-note">
                        有記載：
                        {
                          new Set(
                            items
                              .flatMap((i) => i.candidates)
                              .filter((c) => c.ecology?.abundance?.length)
                              .map((c) => c.taxonId),
                          ).size
                        }
                        /{stats.taxa}
                      </small>
                    )}
                    <select
                      value={filters[k] ?? ""}
                      onChange={(e) =>
                        setFilters((f) => ({ ...f, [k]: e.target.value }))
                      }
                    >
                      <option value="">全部</option>
                      {options[k].map((v) => (
                        <option key={v}>{v}</option>
                      ))}
                    </select>
                  </label>
                ))}
              <div className="filter-actions">
                {availableKeys.length > 7 && (
                  <button
                    className="secondary"
                    onClick={() => setExpanded((v) => !v)}
                  >
                    {expanded ? "收合進階篩選" : "更多特徵篩選"}
                  </button>
                )}
                <button
                  className="secondary"
                  onClick={() => {
                    setSearch("");
                    setRoute("");
                    setReview("");
                    setFilters({});
                  }}
                >
                  清除
                </button>
              </div>
              {(hasFilters || search || route || review) && (
                <button
                  className="secondary"
                  onClick={() =>
                    download(
                      "birds-filtered-candidates.csv",
                      toCsv(candidateTable(filtered, selections)),
                    )
                  }
                >
                  匯出篩選鳥名的全部候選
                </button>
              )}
            </div>
            {filtered.map((i) => (
              <button
                key={i.reviewId}
                className={
                  "bird-row" + (i.reviewId === item?.reviewId ? " active" : "")
                }
                onClick={() => setSelectedId(i.reviewId)}
              >
                <span className="bird-row-name">
                  <strong>{i.originalName}</strong>
                  <small>
                    {i.totalCount} 筆 · {i.candidates.length} 候選 ·{" "}
                    {statusText[reviewStatus(i, selections)]}
                  </small>
                </span>
                <span className="row-chevron">›</span>
              </button>
            ))}
            {!filtered.length && <p className="empty">沒有符合篩選的鳥名。</p>}
          </aside>
          <section className="detail-panel" ref={detailRef}>
            {item ? (
              <>
                <div className="detail-heading">
                  <div>
                    <p className="eyebrow">調查紀錄 · {item.totalCount} 筆</p>
                    <h1>{item.originalName}</h1>
                    <Attribution source={observationSource} />
                    <p>
                      {item.candidates.length} 個候選 ·{" "}
                      {statusText[reviewStatus(item, selections)]}
                      {resolved && item.candidates.length > 1
                        ? " · " + resolved.scientificName
                        : ""}
                    </p>
                  </div>
                </div>
                {Object.keys(item.routeCounts).length > 0 && (
                  <div className="routes">
                    <span>調查樣線</span>
                    <div>
                      {Object.entries(item.routeCounts).map(([r, n]) => (
                        <span className="route-chip" key={r}>
                          {r} <b>{n}</b>
                        </span>
                      ))}
                    </div>
                    <Attribution source={observationSource} />
                  </div>
                )}
                {item.candidates.length > 1 && (
                  <p className="notice">
                    保留所有候選以供比較，請確認實際觀察的物種。
                  </p>
                )}
                {hasFilters && (
                  <p className="source-note">
                    符合篩選的候選已標示，其他候選仍保留供辨識。
                  </p>
                )}
                {!item.candidates.length && (
                  <div className="notice">
                    {reviewStatus(item, selections) === "fetch_failed" ? (
                      <>API 查詢失敗，請重新查詢 TaiCOL。</>
                    ) : (
                      <>
                        <p>查無符合鳥種，請人工填寫學名。</p>
                        <ManualNameForm
                          key={item.reviewId}
                          initial={
                            manualName(item, selections)?.scientificName ?? ""
                          }
                          onSave={(name) => saveManual(item, name)}
                        />
                      </>
                    )}
                  </div>
                )}
                <div className="candidate-grid">
                  {item.candidates.map((c) => (
                    <BirdCard
                      key={c.taxonId}
                      candidate={c}
                      selected={resolved?.taxonId === c.taxonId}
                      manual={item.candidates.length > 1}
                      matching={hasFilters && candidateMatches(c)}
                      onChoose={() => choose(item, c)}
                      onClear={() => clear(item)}
                    />
                  ))}
                </div>
              </>
            ) : (
              <div className="empty-detail">
                沒有符合條件的調查鳥名，請調整篩選。
              </div>
            )}
            <details className="catalog-note">
              <summary>資料來源與分類說明</summary>
              <p>
                六大生態類群為專案科普分類（非正式分類學）；棲地與其他標籤為文獻摘要，可能重疊。TaiCOL
                缺值不代表不存在，並非所有亞種都有獨立的生態及媒體資料。常見程度是來源文獻描述，不是本次調查或即時族群估計。
              </p>
            </details>
          </section>
        </div>
      )}
    </main>
  );
}

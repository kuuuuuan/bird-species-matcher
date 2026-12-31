# Bird Species Matcher｜白河鳥種確認與生態圖鑑 v2.3.0

**本版更新與實際資料狀態請先讀 [UPGRADE-v2.3.md](UPGRADE-v2.3.md)。** 臺灣鳥類名錄、AVONET 匯入程式已加入，尚待取得正式工作簿驗證；EltonTraits 已實際下載與匹配。MOA 新增歷史學名/同物異名比對，待下載詳細頁與待人工來源核對為不同狀態。

將鳥類調查 CSV 轉為 TaiCOL 候選清單，供調查者在網頁、試算表或紙本確認學名；自動擷取分類資訊、農業部生態特徵及可用媒體。專案採 Node.js + TypeScript + React + Vite。來源詳細規格見 [SOURCES.md](SOURCES.md)，重跑流程見 [workflow.md](workflow.md)。

## 1. 啟動網站

建議 Node.js 22.12 以上（此版本以 Node.js 24 進行測試）。在解壓縮後含 package.json 的資料夾開啟終端：

```powershell
npm ci
npm run dev
```

開啟終端顯示的網址。ZIP 已有 public/data/birds.json，**不必重新呼叫 API 或爬蟲才能開啟**；照片、鳥鳴與來源頁是外部網路資源。正式建置：

```powershell
npm run build
npm run preview
```

Vite 產生 dist/，請經 HTTP 服務開啟，不能直接雙擊 dist/index.html。離線審核 HTML 可以直接開啟與列印。node_modules/、dist/ 和私人 .env 不包含於 ZIP。

GitHub repository 僅發布程式碼；為保護觀測座標，整個 `data/`、`public/data/` 和 ZIP 會由 `.gitignore` 排除。因此從 GitHub clone 後，需自行提供 `data/raw/birds.csv` 並執行資料流程，或另行放入已核准公開的 `public/data/birds.json`，網站才有資料可載入。只執行 `npm run dev` 或建置不會自動取得這些被排除的資料。

### 部署至 GitHub Pages

本專案是靜態前端，可由 GitHub Pages 發布，但目前沒有 GitHub Actions 部署工作流程；單純將程式碼 push 上 GitHub 不會自動發布網站。部署時需讓 Actions 執行 `npm ci`、`npm run build`，並將 `dist/` 作為 Pages 成品發布。

若使用 `https://帳號.github.io/專案名稱/` 這種專案網站，請先在 vite.config.ts 設定 `base: "/專案名稱/"`；若使用 `https://帳號.github.io/` 或自訂網域根目錄，則使用 `base: "/"`。之後到 repository 的 Settings → Pages，選擇 GitHub Actions 作為部署來源。`public/data/` 會隨網站公開；人工選擇只存在各瀏覽器的 LocalStorage，不會跨裝置同步。

注意：Logo 使用 public/ 下既有資產；如有需要將 src/branding.ts 的 `logoFile` 設為空字串以使用預設字母標誌。

## 2. 此次附帶資料快照（非新即時抓取）

| 統計 | 結果 |
|---|---:|
| 原始有效觀測列（含重複紀錄） | 695 |
| 原始鳥名寫法 | 52 |
| 正規化後鳥名／審核項目 | 50 |
| 唯一候選鳥名 | 36 |
| 多候選、尚待人工確認鳥名（未載入人工選擇） | 14 |
| 查無符合鳥種 | 0 |
| TaiCOL 名稱查詢失敗 | 0 |
| 不重複 Taxon ID（候選分類群） | 70 |
| 其中種／亞種層級 | 13／57 |
| 特有種／特有亞種候選 | 6／15 |
| 農業部自動比對成功候選 | 42 |
| 有常見程度描述的候選 | 5 |
| MOA 已定位但待下載詳細頁 | 19 |
| MOA 待比對來源／未找到來源 | 3／6 |
| EltonTraits 有資料候選 | 61 |
| 有照片／有可播放錄音候選 | 45／62 |

50 組是正規化後的原觀測名，不是已確認的物種數；70 包含同一名稱的多個種或亞種候選，不能直接當成實際鳥種數。網站統計會由當前 JSON 和瀏覽器選擇紀錄計算。

| 樣線 | 觀測列數 |
|---|---:|
| 虎山農路 | 250 |
| 岩前步道 | 221 |
| 枕頭山北段 | 121 |
| 枕頭山南段 | 103 |

## 3. 網站使用

- 左側：搜尋原觀測名、別名、中文名、學名、Taxon ID；依樣線、比對狀態、棲地、分類、特有性、遷留、保育、常見程度、形態／食性／行為／海拔等篩選。僅顯示有實際值的特徵篩選；多個條件需符合同一候選。當有候選符合時，其他候選仍保留供比較。
- 右側：觀測名、共用樣線及筆數、候選卡片、分類與別名、來源、生態特徵、可用照片及錄音；沒有值或未核對成功的欄位不顯示。來源（原始 CSV、TaiCOL、農業部、媒體原始提供者等）各自標示；原生性、保育來自 TaiCOL；科普類群由程式規則衍生。
- 桌面：兩欄各自滾動，側欄填滿可用高度；行動版維持上下排版。單候選、多候選使用同一圖片框比例。
- 唯一候選：自動對應，但不等於專家已確認。多候選未選取時為「待人工確認」，確認後可取消或改選；「已人工確認」只代表使用者選擇有效 Taxon ID。
- 查無符合鳥種：原觀測名仍保留，顯示「查無符合鳥種，請人工填寫學名」。可輸入暫定學名，存在獨立欄位；不冒充 TaiCOL 驗證或產生 Taxon ID。
- API 查詢失敗是另一狀態，不能當成查無物種；目前沒有網頁內即時重查按鈕，需在專案端重新執行資料流程（例如 `npm run pipeline`）後再建置／部署。
- 微調常見程度：此資料快照有 5 個候選取得文獻描述，因此保留篩選；未來若完全沒有文獻值則自動隱藏。常見程度不是本次觀測數、最新族群估計或紅皮書等級。

## 4. CSV、紙本與人工確認

| 網站操作 | 輸出範圍 |
|---|---|
| 全部鳥種 CSV | 所有整理後鳥名 × 每個候選；零候選也留一列（包含 API 失敗） |
| 待人工確認 CSV | 只保留未確認的多候選與查無符合鳥種；已確認的多候選排除；API 失敗需重查 |
| 觀測紀錄 CSV | 每筆原始有效觀測列，對應候選／確認狀態及人工暫填學名 |
| 列印／審核表 | 預設待人工確認，可切換全部；精簡 CSV、離線 HTML、A4 橫向列印／另存 PDF |
| 匯出篩選鳥名的全部候選 | 目前篩到的鳥名，每個候選仍保留 |

現有資料尚無人工選擇，因此全部 70 列、待人工確認 34 列（14 組）。日後確認後，待人工確認 CSV 會縮小，全部表不刪除其他候選。CLI 另保留舊版 ambiguous（所有多候選，含已確認）檔案，與 pending 不同。

同一觀測名的各候選**共用觀測筆數，無法相加**。CSV 採 UTF-8 BOM、CRLF、引號跳脫、公式注入防護，可用 Excel 開啟。以表格或 HTML 交付調查者，回收後由負責人在網站選擇；Excel 直接修改不是自動回填網站。

使用者選擇存在瀏覽器 LocalStorage（兼容舊版鍵值），請從審核表「備份選擇 JSON」下載到本機。CLI 預設不讀瀏覽器：

```powershell
npm run export
npm run export -- --selections=birds-selections.json
```

後者使用指定 JSON 產出已選擇成果。清除瀏覽器資料或更換網站網址可能遺失選擇；目前無跨裝置同步與前端匯入備份功能，JSON 可供 CLI 匯出。

## 5. 從新 CSV 自動取得資料

主要輸入 data/raw/birds.csv，至少需有「鳥種」「樣線」欄位；現有欄位為代號、樣線、Point count、緯度、經度、鳥種。原始每列代表一筆觀測，程式不將彙總 CSV 的數量欄當成筆數。接受 UTF-8（含 BOM）或 CP950；清除空列及合計列，正規化台／臺字樣，保留原始有效觀測列。birds-category.csv 是原始彙總對照文件，**非 pipeline 輸入**。

```powershell
npm run pipeline
```

等同前四個指令及 pipeline:enrich。每段可獨立執行及驗收：

| 指令 | 完成工作與主要輸出 |
|---|---|
| npm run prepare:data | CSV → data/processed/birds.json |
| npm run fetch:taicol | TaiCOL nameMatch＋taxon → public/data/birds.json、candidates.json |
| npm run fetch:official | TaiCOL 臺灣鳥綱分類 API 分頁 → data/api-cache/taicol/aves-*.json |
| npm run enrich:official | 核對 Taxon ID 與學名，補齊分類、別名、保育及類群 → public/data/ |
| npm run crawl:moa | 農業部 HTML 爬蟲，產生 index、profiles、report 與 JSON 合併 |
| npm run fetch:tbia | TBIA V2 occurrence API 查照片／錄音，產生 media、report 與 JSON 合併 |
| npm run fetch:media | iNaturalist、Commons、Xeno-canto 照片錄音備援 → 媒體快取及 public/data/ |
| npm run merge:automatic | 整合已取得的農業部與 TBIA 自動成果 → public/data/ |
| npm run export | 輸出 data/reviewed/ 候選、觀測 CSV、審核 HTML |
| npm run pipeline:enrich | 依序執行 crawl:moa、fetch:tbia、fetch:media、merge:automatic、export |
| npm run fetch:taieol | 選用，需要 TaiEOL Token，追加授權錄音；執行後再 export |
| npm run export:review | 同 npm run export |
| npm run typecheck / npm test / npm run build | TypeScript 型別／單元測試／正式建置 |

若某個外部來源失敗，先讀取命令摘要及 data/automatic/*-report.csv。pipeline:enrich 會繼續其他獨立階段並以非零狀態提示失敗，不代表其他已取得資料被刪除。完整重跑候選可能重建前端 JSON，需再執行後續擷取和合併。請參閱 [workflow.md](workflow.md) 的快取／清除說明。

### API 金鑰

複製 .env.example 成 .env，按需要設定：

```dotenv
XENO_CANTO_API_KEY=
TAIEOL_API_TOKEN=
```

TaiCOL、TBIA 公開 occurrence、iNaturalist、Wikimedia 無需在此程式設定金鑰；農業部為公開網站爬蟲。TaiEOL 未取得 token 可先跳過；沒有 Xeno-canto key 時只走其他來源。金鑰存本機 .env，不公開、不置入前端。

### 更換左上角 LOGO／網站文字

1. 放入 public/logo.png（也可用 SVG、WebP 等實際自有圖片）。
2. 修改 src/branding.ts 的 BRANDING：

```ts
export const BRANDING = {
  title: "我的鳥類圖鑑",
  subtitle: "我的調查計畫",
  logoFile: "logo.png",
  fallbackMark: "B",
};
```

logoFile 為相對 public/ 的路徑，不需加 public/ 或起始斜線；空字串使用原本字母標誌。調整圖片尺寸請修改 src/styles.css 的 .brand-logo；瀏覽器分頁標題及 favicon 可在 index.html 的 head 修改。

## 6. 專案資料夾與檔案

以下列出本機完整工作目錄；GitHub repository 不會包含 `.gitignore` 排除的觀測資料、產生資料及 ZIP。

以下列出本機完整工作目錄；GitHub repository 不會包含 `.gitignore` 排除的本機資料、快取、輸出成果及 ZIP。

```text
bird-species-matcher/
├── README.md                         # 入口、使用方式、資料統計、指令
├── SOURCES.md                        # 來源、API 呼叫、爬蟲、授權、實作狀態
├── workflow.md                       # 重跑及驗收步驟、快取、清除方式
├── .env.example                      # API 金鑰設定範本，無真實金鑰
├── .gitignore                        # 排除私人金鑰、建置、HTML 快取
├── package.json                      # Node.js 指令與依賴
├── package-lock.json                 # 鎖定依賴版本
├── tsconfig.json                     # TypeScript 設定
├── vite.config.ts                    # Vite 設定
├── index.html                        # 網頁入口與分頁標題
├── scripts/
│   ├── prepare-data.ts               # 解析、正規化、依樣線彙總 CSV
│   ├── fetch-taicol.ts               # TaiCOL 名稱比對及候選明細
│   ├── fetch-official.ts             # TaiCOL 鳥綱分頁快取
│   ├── enrich-official.ts             # 分類資料合併、科普類群
│   ├── crawl-moa.ts                  # 農業部索引及物種頁爬蟲
│   ├── fetch-tbia.ts                 # TBIA occurrence 媒體 API
│   ├── fetch-media.ts                # 國際媒體備援 API、快取、統計
│   ├── fetch-taieol.ts               # 選用 TaiEOL 授權鳥鳴
│   ├── automation-common.ts          # HTTP、共用檔案與合併邏輯
│   ├── merge-automatic.ts             # 重新合併自動化成果
│   ├── pipeline-enrich.ts             # 串接來源並輸出執行摘要
│   └── export-results.ts             # 批次產生 CSV 及列印 HTML
├── src/
│   ├── main.tsx                      # React 啟動
│   ├── App.tsx                       # 主介面、篩選、人工確認及匯出
│   ├── branding.ts                   # LOGO、中文標題與副標
│   ├── styles.css                    # 版面、圖片框、響應式與列印
│   ├── types.ts                      # 各 JSON 資料模型
│   ├── catalog.ts                    # 名稱整理、審核狀態、候選比對與統計
│   ├── ecology.ts                    # 科普類群、棲地分類、篩選選項
│   ├── sources.ts                    # 每欄來源與媒體優先順序
│   ├── moa.ts                        # HTML 解析、學名比對、規則摘要
│   ├── tbia.ts                       # TBIA 結構、分類與媒體授權判定
│   ├── taieol.ts                     # TaiEOL 錄音與授權判定
│   ├── storage.ts                    # LocalStorage 人工審核紀錄
│   ├── export.ts                     # 資料表、CSV、HTML 產生器
│   └── vite-env.d.ts                 # Vite 型別宣告
├── data/
│   ├── raw/
│   │   ├── birds.csv                 # 主輸入；請保留
│   │   └── birds-category.csv         # 彙總對照，並非程式輸入
│   ├── processed/birds.json          # 預處理結果
│   ├── api-cache/
│   │   ├── taicol/aves-*.json        # API 分頁快照
│   │   ├── moa/*.html                # 圖鑑原始 HTML（本機快取）
│   │   └── commons-media.json        # 國際媒體來源快取
│   ├── automatic/
│   │   ├── moa-index.json            # 農業部列表索引
│   │   ├── moa-profiles.json         # 自動比對及抽取結果
│   │   ├── moa-report.csv            # 每候選成功／缺漏／錯誤原因
│   │   ├── tbia-media.json           # 每候選媒體及授權資料
│   │   └── tbia-report.csv           # 每候選 TBIA 查詢狀態
│   └── reviewed/
│       ├── birds-all-candidates.csv
│       ├── birds-all-review-compact.csv
│       ├── birds-all-review-print.html
│       ├── birds-pending-candidates.csv
│       ├── birds-pending-review-compact.csv
│       ├── birds-pending-review-print.html
│       ├── birds-ambiguous-candidates.csv
│       ├── birds-ambiguous-review-compact.csv
│       ├── birds-ambiguous-review-print.html
│       └── birds-reviewed.csv        # 原始觀測＋比對結果
├── public/
│   ├── logo-2-2.webp                # 網站品牌圖
│   └── data/
│       ├── birds.json                # 前端主資料（觀測＋候選＋生態媒體）
│       └── candidates.json            # 候選簡化索引
└── tests/
    ├── catalog.test.ts               # 名稱與候選核對測試
    ├── automation.test.ts            # 農業部／TBIA 等解析測試
    ├── data.test.ts                  # 附帶資料及輸出驗證
    └── review.test.ts                # 零候選、待確認、來源及輸出測試
```

舊版 data/official/ 人工生態來源檔不存在於此版，也不被執行流程讀取；資料來源為原始 CSV、API 及爬蟲規則產物。data/reviewed/ 是輸出，不是資料庫。原始 HTML 快照隨本機專案保留作重現，正式 Vite 網站不發布這個資料夾。

## 7. 目前範圍與後續 MAP / PostgreSQL

現行專案是人工審核工具與鳥類圖鑑；尚未實作 Leaflet、GeoJSON 地圖、資料庫或 WA 即時 API 代理。未來可放 public/maps/routes.geojson（FeatureCollection，LineString/MultiLineString，properties.route 與 CSV 樣線一致；座標順序經度、緯度），搭配 Leaflet 依樣線顯示觀測清單。可將已確認的結果與 Taxon ID、有效學名、樣線、筆數、原觀測名存入 PostgreSQL；人工暫填學名與真正確認的 ID 必須分開。外部 API 若需金鑰，應由 Node.js 服務代理，不把金鑰放瀏覽器。

# 從 CSV 到鳥種審核的完整工作流程｜v2.3.0

**新版資料來源、指令與實測狀態以 [UPGRADE-v2.3.md](UPGRADE-v2.3.md) 為準。** 新增 TWBF、AVONET、EltonTraits 及 coverage；完整 pipeline 自動串接。生態單獨更新請使用 upgrade 所列指令。

## 0. 先確定目的

- 只開啟現有成果：npm ci → npm run dev，無須重抓。
- 重新匯出現有成果：npm run export，無須重抓。
- 由原始 CSV 完整自動重跑：以下第 1–7 步。備份現有成果和人工選擇。
- 單獨測試來源：只執行該來源，不必重載 CSV。

## 1. 輸入

將觀測 CSV 放在 data/raw/birds.csv，必須有「鳥種」「樣線」。一列為一筆觀測，原始座標會保留但現有網站不繪地圖。data/raw/birds-category.csv 為舊彙總參考，不用改名替換主輸入。若只有已彙總的「鳥名＋數量」檔，須另寫讀取器或轉成符合本版的一筆一列格式，否則會把每列當 1 筆。

```powershell
npm ci
npm run prepare:data
```

檢查 data/processed/birds.json 中 rows（有效觀測）與 items（正規化鳥名）、totalCount、routeCounts。

## 2. TaiCOL 候選

```powershell
npm run fetch:taicol
```

產生 public/data/birds.json、candidates.json。nameMatch 與 taxon 明細核對，候選全部保留；零候選仍留原觀測名。console 統計 unique、multiple、not_found、fetch_failed。此步重新建立候選 JSON，會清掉先前附加的生態與媒體，因此須接著執行下面步驟。

## 3. TaiCOL 完整分類

```powershell
npm run fetch:official
npm run enrich:official
```

第一個命令重新下載分頁到 data/api-cache/taicol/；全部下載成功才置換，失敗保留原快取。第二個命令讀快取並補進 public/data/。確認候選有 taxon、taxonomy、nameId。若僅使用既有有效分類快取，可省略 fetch:official。

## 4. 自動爬蟲與媒體 API

```powershell
npm run crawl:moa
npm run fetch:tbia
npm run fetch:media
npm run merge:automatic
npm run export
```

亦可一個指令 npm run pipeline:enrich（依序執行上述命令；獨立來源失敗繼續其餘階段）。完整 npm run pipeline 由第 1 步至這一步，前四段以 && 連接，失敗會中止後續；pipeline:enrich 所含階段則可獨立繼續。報告及非零退出碼需要檢查。

| 檢查項目 | 檔案 | 如何解讀 |
|---|---|---|
| 農業部來源 | data/automatic/moa-report.csv | automatic_rules 可用；needs_review 代表來源學名／中文名未充分核對；no_source 缺來源；error 請檢查 HTML／網路 |
| TBIA API | data/automatic/tbia-report.csv | ready／link_only 為有來源；bounded 僅查到分頁上限；error／not_checked 非零結果 |
| 農業部結果 | data/automatic/moa-profiles.json | 採 api_names_v1/v2、自動規則且候選 ID／學名一致的結果 |
| TBIA 結果 | data/automatic/tbia-media.json | 媒體類型、來源、授權、查詢狀態 |
| 國際媒體 | data/api-cache/commons-media.json | API 結果快取與來源；console 分開統計各來源 |
| 網站整合 | public/data/birds.json | 候選、分類、MOA 生態及媒體；無值不編造 |

先測試 TBIA 單一物種：npm run fetch:tbia -- --limit=1 --refresh。若 HTTP 500，檢查官方文件、網路與服務，不當作查無。在目前附帶快照 TBIA 未成功取得媒體。詳細的各來源呼叫方式見 SOURCES.md。

如申請到 TaiEOL token：將 .env.example 複製為 .env 並填入 TAIEOL_API_TOKEN，npm run fetch:taieol → npm run export。選配 XENO_CANTO_API_KEY 供國際鳥鳴備援使用。TaiEOL 不在預設 pipeline 內。

## 5. 閱讀網站、交付審核

```powershell
npm run dev
```

- 使用左側比對狀態與特徵篩選。候選數大於一且未選擇的鳥名為待人工確認。
- 「全部鳥種 CSV」留所有候選（含零候選及 API 失敗）；「待人工確認 CSV」僅未確認多候選和零候選查無者。API 失敗先重查。
- 精簡審核表和 HTML 可以交付、印出、填寫。候選共享筆數，不能加總。
- 回收後網頁中確認對應候選，或查無時暫填學名。暫填學名與 TaiCOL 確認欄分開，無 Taxon ID。
- 下載備份選擇 JSON。網頁沒有自動上傳審核 CSV、跨瀏覽器同步功能。
- CLI 可指定 selections JSON 重產資料：npm run export -- --selections=birds-selections.json。

## 6. 建置、最終輸出

```powershell
npm run typecheck
npm test
npm run build
npm run preview
```

本版測試中 data.test.ts 包含上傳資料快照的固定數字（695、50、70 等），若換新 CSV 或 API 變動，應檢查與更新快照斷言，不能把舊數字當成新資料必須維持的結果。review.test.ts 等合成測試獨立驗證審核與匯出邏輯。

## 7. 重跑、快取與覆蓋規則

先備份 data/raw/、.env、下載的人工選擇 JSON 及想保留的既有成果。**最好複製專案資料夾後再清除產物。** 清除檔案不會清除瀏覽器 LocalStorage；如需全新人工審核，先備份並只移除本網站的對應儲存鍵 bird-species-matcher-selections-v2（及舊鍵 bird-species-matcher-reviews）。

| 路徑 | 可刪除？ | 重新產生方式 |
|---|---|---|
| data/raw/ | 不刪除 | 原始調查資料 |
| data/processed/ | 可以 | npm run prepare:data |
| data/api-cache/taicol/ | 可以 | npm run fetch:official |
| data/api-cache/moa/ | 可以 | npm run crawl:moa；將實際重抓 HTML |
| data/api-cache/commons-media.json | 可以 | npm run fetch:media |
| data/automatic/ | 可以 | npm run crawl:moa 和 npm run fetch:tbia |
| public/data/ | 可以（網站暫無資料） | fetch:taicol 開始，再 enrich、merge 等 |
| data/reviewed/ | 可以（注意已手動修改試算表需先另存） | npm run export |
| dist/ | 可以 | npm run build |
| node_modules/ | 可以 | npm ci |
| .env、程式、人工選擇備份、自己的 LOGO 與地圖檔 | 保留 | 不由 pipeline 產生 |

將以上生成資料清空後，npm run pipeline 從原始 CSV 重跑。注意網路失敗、速率限制、API 權限與資料更新會使結果與舊快照不一樣；不要期待每次都得到 70 候選或相同媒體。原始 CSV 不會被覆寫；輸出 CSV／HTML 會同名覆寫；分類快取完整成功後置換，媒體快取會重用已查結果，農業部與 TBIA 也會使用快取。若希望刷新來源，使用 --refresh；若要完全不保留歷史產物，先備份清除各生成資料夾。

目前已無 data/official 人工整理資料依賴；人工工作只剩觀測身分審核、圖鑑來源需核對等任務，不會偷偷從人工生態檔填值。

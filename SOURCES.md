# 資料來源、自動化方式及實作狀態｜v2.3.0

本文依實際程式與上傳專案所附資料快照撰寫。已實作程式、快照有結果、實際連線成功是三件不同的事。此次 MOA 使用原始 HTML 快取重跑；EltonTraits 已取回正式資料；TWBF、AVONET 下載仍待完成，三者的執行及驗證狀態以 [UPGRADE-v2.3.md](UPGRADE-v2.3.md) 為準。

## 一、現行自動化資料來源

| 項目 | 來源 | 方式 | 對應檔案 | 現有結果／狀態 |
|---|---|---|---|---|
| 原觀測名、樣線、各路線筆數、點位原始欄位 | data/raw/birds.csv | 本機 CSV 自動讀取及統計 | scripts/prepare-data.ts | 695 筆、50 組正規化鳥名 |
| 標準中文名、有效學名、Taxon ID、候選 | [TaiCOL 臺灣物種名錄](https://taicol.tw/zh-hant/api) | API | scripts/fetch-taicol.ts | 70 個候選 ID；14 個原觀測名有多候選 |
| Name ID、中文別名、同物異名 | TaiCOL | API | scripts/fetch-official.ts、scripts/enrich-official.ts | 70 候選有分類明細；個別欄位可缺值 |
| 界門綱目科屬種亞種、特有性、原生性／入侵性 | TaiCOL | API | 同上；src/ecology.ts 標籤 | 種、亞種分開；依 API 欄位，不推定 |
| 法定保育、臺灣紅皮書、IUCN 紅皮書 | TaiCOL | API | 同上 | 保育風險而非常見程度 |
| 陸域、淡水、半鹹水、海洋 | TaiCOL | API | 同上 | 粗略環境，非詳細生態 |
| 六大生態類群 | TaiCOL 目／科 | API＋本機規則 | src/ecology.ts、scripts/enrich-official.ts | 科普分類；未能歸類者不強制 |
| 臺灣遷留型態及常見程度（優先） | [2026 臺灣鳥類名錄](https://www.bird.org.tw/download/5698) | XLSX 自動下載與解析 | scripts/fetch-reference.ts、src/reference-traits.ts | 程式已實作；官方 XLSX 待取得驗證 |
| 功能性狀、全球棲地和形態量測 | [AVONET](https://doi.org/10.6084/m9.figshare.16586228) | XLSX 自動下載與解析 | 同上 | 程式已實作；官方 XLSX 待取得驗證 |
| 食性、覓食層級與體重 | [EltonTraits](https://esapubs.org/archive/ecol/E095/178/) | TSV 自動下載與解析 | 同上 | 已下載官方資料，61/70 候選匹配 |
| 棲地細分類、海拔 | [農業部農業知識入口網鳥類圖鑑](https://kmweb.moa.gov.tw/theme_list.php?theme=bird_illustration) | **HTML 爬蟲＋規則整理** | scripts/crawl-moa.ts、src/moa.ts | 棲地 42、海拔 36 候選 |
| 形態、食性、行為 | 農業部鳥類圖鑑 | 爬蟲＋規則整理 | 同上 | 形態 26、MOA 食性 4、行為 29 候選 |
| 臺灣常見程度、遷留型態 | 農業部鳥類圖鑑 | 爬蟲＋規則整理 | 同上 | 各 5 候選；不是觀測次數估算 |
| 生態介紹 | 農業部鳥類圖鑑 | 爬蟲＋規則式摘要 | 同上 | 42 候選，不是 AI 生成或整頁轉載 |
| 圖鑑選錄鳥鳴／來源頁 | 農業部鳥類圖鑑 | 爬蟲取來源連結 | 同上 | 25 候選有連結；圖鑑連結非必政府自錄 |
| 圖片、聲音 | [TBIA 臺灣生物多樣性資訊聯盟](https://tbiadata.tw/zh-hant/api/doc) | 公開 V2 occurrence API | scripts/fetch-tbia.ts、src/tbia.ts | 沿用上傳快照：52 候選有圖片來源連結、40 有鳥鳴來源連結；未新增可直接播放媒體 |
| 典藏鳥鳴 | [TaiEOL 臺灣生命大百科](https://data.taieol.tw/) | API，需 Token | scripts/fetch-taieol.ts、src/taieol.ts | 已有可執行程式及模擬測試，等待有效 Token；此快照無結果 |
| 照片備援 | [iNaturalist](https://api.inaturalist.org/v1/docs/) | API | scripts/fetch-media.ts | 45 候選有照片 |
| 照片／鳥鳴備援 | [Wikimedia Commons](https://www.mediawiki.org/wiki/API:Main_page) | API | scripts/fetch-media.ts | 程式已實作，此快照無實際採用 |
| 鳥鳴備援 | [Xeno-canto](https://xeno-canto.org/explore/api) | API V3，需 Key | scripts/fetch-media.ts | 62 候選有錄音 |
| 人工選擇、暫填學名 | 調查者 | 人工確認，非來源知識 | src/storage.ts、src/App.tsx | LocalStorage 和匯出，不冒充 API 結果 |

上述生態覆蓋以 Taxon ID 個數計算，不是已確認物種數。42 個 MOA 成功候選中，資料可能為種層級參考；19 個已定位但待下載詳細頁（needs_fetch），3 個待核對來源（needs_review），6 個 no_source。缺值不表示該鳥不存在／沒有該特徵。需要核對的是圖鑑資料匹配，不等同原始觀測的多候選審核。

### 1. TaiCOL（API）

官方文件：https://taicol.tw/zh-hant/api

程式目前呼叫（GET；以實際鳥名、ID 取代範例）：

```text
https://api.taicol.tw/v2/nameMatch?name=白頭翁
https://api.taicol.tw/v2/taxon?taxon_id=t0085571&limit=10
https://api.taicol.tw/v2/taxon?taxon_group=Aves&is_in_taiwan=true&limit=300&offset=0
```

- fetch-taicol.ts：URL 編碼觀測名，取得 nameMatch 的 taxon_id，逐 ID 查明細；保留全部可辨識候選。不將 HTTP 失敗或無效回傳直接標成「查無」。請求失敗需重查，重跑會重建 public/data/。
- fetch-official.ts：以上述第三種 API 分頁抓取臺灣鳥綱 taxon 明細，全部成功才置換舊分類快取。
- enrich-official.ts：以 Taxon ID 及 simple_name 核對快取；使用 name_id、common_name_c、alternative_name_c、synonyms、higher_taxa、rank、is_endemic、is_in_taiwan、alien_type、protected、redlist、iucn、is_terrestrial、is_freshwater、is_brackish、is_marine、updated_at 等。
- 程式未使用 API 金鑰。頁面依每筆 TaiCOL sourceUrl 提供可追溯原始物種頁。

### 2. 農業部農業知識入口網（爬蟲，非 API）

圖鑑列表：https://kmweb.moa.gov.tw/theme_list.php?theme=bird_illustration

```text
GET https://kmweb.moa.gov.tw/theme_list.php?theme=bird_illustration&page=1&display_num=80
GET https://kmweb.moa.gov.tw/theme_data.php?theme=bird_illustration&id=5
```

以 Node.js fetch 擷取公開 HTML，依索引頁的圖鑑 ID、中文與學名比對，下載對應頁。src/moa.ts 解析形態特徵、棲地與習性、遷留型態、資料出處與聲音欄，使用保守規則整理標籤、分段摘要。優先精確學名及 API 中文名／別名；亞種可用明確同種來源並標示範圍。不使用舊版人工映射。新版 matchPolicy=api_names_v2 使用同物異名及上層物種資訊；接受已驗證 v1 或 v2 的 automatic_rules 資料。

```powershell
npm run crawl:moa
npm run crawl:moa -- --refresh
npm run crawl:moa -- --limit=3
npm run crawl:moa -- --taxon=t0085571
npm run crawl:moa -- --offline
```

流程會快取 HTML，7 日內優先讀取，支援 --html-dir=資料夾進行離線重播（需要列表及相應 ID 的 HTML）。公開網頁無金鑰，但抓取前確認網站使用規範、robots 和作品授權；低頻率串行、遇拒絕停止，不繞限制。勿將完整 HTML 快取部署至網站。錄音僅提供原頁或 Xeno-canto 來源連結，不下載轉載、不冒充政府自錄。

### 3. TBIA V2（公開 API）

官方文件：https://tbiadata.tw/zh-hant/api/doc

```text
GET https://tbiadata.tw/api/v2/occurrence?taxonID=t0085571&hasMedia=true&mediaType=audio&limit=20
GET https://tbiadata.tw/api/v2/occurrence?taxonID=t0085571&hasMedia=true&mediaType=image&limit=20
```

- 目前只用公開 occurrence 查詢媒體，程式不使用 API Key、不查限制型精確座標、不儲存出現紀錄座標。
- 預設每種媒體查最多兩頁、每頁 20 筆；解析 links.next，限制同一官方 endpoint。--pages=5 可提高上限（程式最多 10 頁）。
- 以 taxonID 與 scientificName 核對。讀取 associatedMedia、mediaLicense、references、resourceCitationIdentifier、partnerName、sourceDatabase、datasetName、tbiaID、recordedBy。
- CC0、有直接檔案類型及明確提供單位才自動嵌入；其他保留連結供核對授權。recordedBy 不是媒體著作人，TBIA合作單位的作品也不都屬政府。
- HTTP 500 保存錯誤，不視為無紀錄；連續三次失敗或遇 403／429 停止。報告的 not_checked、error、stale、bounded、no_records 等狀態分開。快照內 3 次 HTTP 500，2 個候選 error、68 個未查詢。尚未取得實際媒體，不代表 TBIA 沒有相關資料。

```powershell
npm run fetch:tbia -- --limit=1
npm run fetch:tbia -- --taxon=t0085571 --pages=2 --refresh
npm run fetch:tbia
```

執行後看 data/automatic/tbia-report.csv；7 日內已完成結果可重用，--refresh 強制重查。先以少量確認網路與回傳格式，避免大量失敗。

### 4. TaiEOL（選用 API，待申請）

官方文件／申請入口：https://data.taieol.tw/

```text
GET https://data.taieol.tw/api/v2/taieol_object/taxon_id/{TaxonID}?token={Token}&per_page=200&page=1
```

將 TAIEOL_API_TOKEN 放入 .env，執行 npm run fetch:taieol 再 npm run export。程式至少間隔 6.5 秒，單次執行最多 90 次請求；每日總額仍須自行遵守官方限制。核對分類群 ID、學名與錄音格式、作者／引用、CC0 或 CC BY，成功才嵌入。未設定 token 會跳過且不修改資料；此版沒有實際 Token 測試。TaiEOL 生態解說的 API 未接入本版。

### 5. 國際媒體（備援 API）

| 來源 | 文件／請求 | 需要 Key |
|---|---|---|
| iNaturalist | [API v1](https://api.inaturalist.org/v1/docs/)；GET https://api.inaturalist.org/v1/taxa/autocomplete?q={學名}&per_page=10 | 否 |
| Wikimedia Commons | [MediaWiki Action API](https://www.mediawiki.org/wiki/API:Main_page)；GET https://commons.wikimedia.org/w/api.php，action=query、generator=search、gsrsearch=filetype:bitmap 或 audio + 學名、prop=imageinfo、iiprop=url｜extmetadata | 否 |
| Xeno-canto | [API](https://xeno-canto.org/explore/api)；GET https://xeno-canto.org/api/3/recordings?query=gen:{屬名}%20sp:{種小名}&per_page=20&key={Key} | XENO_CANTO_API_KEY |

scripts/fetch-media.ts 紀錄不同媒體來源、作者及授權；快取可重用，--refresh 強制重查。iNaturalist 優先取照片，Commons 為照片與鳥鳴備援，Xeno-canto 補鳥鳴。國際媒體的學名核對可能僅到種層級，不能保證臺灣錄製或亞種辨識。產出摘要依實際來源和金鑰狀態顯示，不固定印出缺少 Key 提示。網站圖片採 TBIA → 國際備援，播放錄音採 TaiEOL → TBIA → 國際備援；農業部選錄錄音另列來源連結。作者與授權依每筆資源核對，尤其非商用授權不宜直接用於商業部署。

## 二、未來可新增（尚未實作自動擷取／分析）

| 資源 | 項目 | 潛在方式 | 現況 |
|---|---|---|---|
| [林業及自然保育署](https://www.forest.gov.tw/)／[生態百科](https://media.forest.gov.tw/encyclopedia_01.php?c=d) | 生態專文、保育、研究報告 | 人工補充／評估爬蟲 | 未開發 |
| [臺灣國家公園](https://www.taiwan.nps.gov.tw/) | 棲地及生態解說 | 人工補充／評估爬蟲 | 未開發 |
| [TaiEOL](https://taieol.tw/) | 生態解說、圖片、其他資料 | 人工補充／取得適用 API 權限後開發 | 未實作此部分；既有鳥鳴 API 另見上節 |
| [臺灣繁殖鳥類大調查](https://sites.google.com/view/bbstaiwan/) | 鳥音補習班、繁殖鳥類監測 | 人工補充／開放資料分析 | 未開發 |
| [TBN 臺灣生物多樣性網絡](https://www.tbn.org.tw/) | 出現資料、族群及時空分布 | 開放資料／適用 API | 未開發 |
| [TBIA](https://tbiadata.tw/zh-hant/api/doc) | 發現率、分布／族群 | API＋調查努力量等分析 | 既有程式只查媒體，未實作族群分析 |

未列為現行自動來源的資料皆不會由此版自動查回；不能將本表當作已取得授權或已完成爬蟲。未來先確認官方 API、資料授權與使用限制，再實作；不能以資料庫搜尋結果筆數直接推論稀有度。

## 三、資料來源稽核方式

- data/api-cache/taicol/：實際 API 快照；data/api-cache/moa/：上傳專案已保留的原始網頁；commons-media.json：國際媒體快取。
- data/automatic/moa-profiles.json 依 matchPolicy=api_names_v1/v2、候選 ID 與學名核對；非人工整理檔。moa-report.csv 和 tbia-report.csv 保留診斷資訊；網站不顯示給一般使用者的空白或錯誤提示，但研究者可查報告。
- data/official/ 舊版人工檔已不在本專案，不讀取 moa-approved-mappings.json、moa-source-index.json、verified-candidate-names.json、ecology-facts.tsv、extra-ecology.json、domestic-sounds.json。
- Adapters、爬蟲、API、整合和輸出均在程式碼內；來源網址和取得方式可追溯。規則摘要不等於完整文獻審查，也不保證外部連結仍可用。每筆原始調查名稱仍保存於觀測表，而非由網路取代。


## 3. 新增參考資料來源

完整下載連結、名錄縮寫及工作表規格見 [UPGRADE-v2.3.md](UPGRADE-v2.3.md)。EltonTraits 發布頁說明無版權或專有使用限制，仍須引用原研究；體重原始來源另依資料列保留。AVONET / 臺灣名錄需依出版方引用及授權使用。

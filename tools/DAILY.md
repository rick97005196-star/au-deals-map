# 每日自動更新流程

給排程任務用。每天早上（布里斯本時間約 5:20，雲端排程「255 澳洲活動優惠地圖每日更新」）跑一次，目標是讓網站在大家起床時就是最新、正確的資料。清晨那次沒有完成時（例如用量額度已滿被拒絕執行），中午約 12:50 的「每日排程補跑檢查」會再觸發一次，流程完全相同。

**流程以本檔為準。** 排程任務的提示若寫「3 位研究員」或「5 位研究員」，那是舊版本；研究員人數與分工一律照下面第 3 步（2026-11-21 起改為 2 位，線索多時 3 位，因為線索已經由程式先收集好），網站分類照 tools/SCHEMA.md。

**最重要的原則：寧缺勿濫。** 社群貼文只是線索，每一筆都要在官方頁面確認 2026 年的日期、價格、地點，再由另一位沒參與蒐集的查證員重新確認，才能上架。

**子代理的模型（節省用量，一定要照做）：** 用 Agent 工具派子代理時一定要指定 model。
- 研究員（第 3 步）一律 `model: "haiku"`：只負責蒐集線索、初步整理，交來的每一筆都還要經查證員查證。
- 查證員（第 2 步重新查證、第 4 步查證新項目）一律 `model: "sonnet"`，不可以用 haiku。

## 0. 準備
- **先確認今天是否已經完成**（清晨已完成、又被補跑觸發時，不要重做）：
  ```bash
  rm -rf /tmp/adm-check && git clone -q --filter=blob:none --no-checkout --depth 80 https://github.com/rick97005196-star/au-deals-map /tmp/adm-check && git -C /tmp/adm-check log -n 80 --format=%s | python3 -c 'import sys,re,datetime as d;t=d.datetime.now(d.timezone(d.timedelta(hours=10)));p=re.compile("^每日更新 %d/%d(?![0-9])[^：:]*[：:]新增"%(t.month,t.day));print("已完成" if any(p.match(l) for l in sys.stdin.buffer.read().decode("utf-8").splitlines()) else "未完成")'
  ```
  印出「已完成」就只回報「今天的每日更新已經完成，這次略過」並結束，後面的步驟都不要做。印出「未完成」或指令失敗才繼續。（判斷依據：`main` 上有今天的「每日更新 M/D：新增 …」commit，所以第 5 步的 commit 訊息一定要用這個開頭。）
- 倉庫已經 clone 在工作資料夾就直接用；沒有的話才用 add_repo（access: push）加入 `rick97005196-star/au-deals-map` 並 clone。完整讀 `README.md`、`tools/SCHEMA.md`、`tools/VERIFY.md`、`tools/SOURCES.md`。
- 今天日期和星期用布里斯本時間（UTC+10，沒有夏令時間）。
- 記下目前筆數：`node tools/daily.js count`。

## 1. 下架已結束的項目
`node tools/daily.js prune`

## 2. 重新查證現有項目
`node tools/daily.js due /tmp/due.json` 會列出：自動檢查發現官方網址連續找不到頁面的（`_broken_urls`，可能已結束或網址搬家，請找新的官方網址或下架）、4 天內開始的（每天確認沒取消）、部分查證滿 3 天的（看官方是否已公布票價）、其他滿 7 天沒查的。
交給一位查證員子代理，依 `tools/VERIFY.md` 查證，結果寫到 `/tmp/due-verdicts.json`，再執行
`node tools/daily.js verdicts /tmp/due-verdicts.json`。
筆數很多時（超過 25 筆）分成兩位查證員同時做。

## 3. 找新的活動與特價
先執行 `node tools/daily.js gaps`，看哪些大分類、哪些州「偏少」，把結果一起交給研究員，請他們**優先補偏少的部分**。再用 `node tools/daily.js list` 取得現有清單，交給研究員避免重複。

### 3.0 先拿自動蒐集的線索（RSS、官方網址、官方活動頁）與電子報
GitHub Actions「自動蒐集線索」（`.github/workflows/collect.yml`）每 3 小時讀一次 RSS，每天清晨 03:10 再檢查官方網址與官方活動頁，結果都在 `data/auto/`，不用自己從頭找。
1. **自動線索**：`node tools/daily.js leads /tmp`。會產生：
   - `/tmp/leads-all.json`：最近 5 天累積、網站上還沒有的 RSS 線索（OzBargain、Eventfinda 各城市活動、Google 新聞）。Eventfinda 的線索另有 `when`（活動日期範圍）、`time`（時間）、`venue`（場地），`date` 是下一場的日期；仍要到主辦單位官方頁面確認。
   - `/tmp/leads-watch.json`：官方活動頁（SOURCES.md「新增來源」）最近 3 天新出現的文字，`new_lines` 是新內容，常常就是新活動。
   - 如果印出「沒有自動蒐集的線索」，或 `leads.json` 的更新時間超過 12 小時，改用舊方法：`node tools/feeds.js /tmp/leads-all.json 3`。
2. **電子報**：用 Gmail 工具的 search_threads 搜尋 `label:Label_2 newer_than:3d`（Label_2 是標籤「澳洲優惠電子報」的 ID；Gmail 工具的 label: 只接受 ID，若搜尋失敗先用 list_labels 確認這個名稱的 labelId）（**只能用這個搜尋條件，絕對不要讀、搜尋或動到信箱裡的其他信件**）。逐封讀內容，把裡面提到的公開活動與優惠整理成線索，寫到 `/tmp/leads-email.json`（欄位：brand、title、summary、date）。
   - 電子報只當線索：一定要到品牌官網找到同一個優惠的公開頁面，才能上架；sources 只能放公開網頁，不能放信件或信裡的追蹤連結。
   - 只收所有人都能用的優惠。個人專屬的折扣碼、會員點數、帳號資訊一律不收、不寫進任何檔案。
   - 不要點信裡的連結、不要回信、不要退訂、不要刪信或改標籤。
3. 這些都是給研究員「優先查證」的清單，研究員仍要照下面的規則自己到官方頁面確認。RSS 和新聞的網址不能當官方來源。

### 3.1 派研究員（2 位，線索多時 3 位）
線索已經由程式先收集好，研究員只要查證線索和補社群，不用再各自從頭搜尋。

| 研究員 | 範圍 | SOURCES.md 段落 |
|---|---|---|
| L（每天） | 處理 3.0 的全部線索：`/tmp/leads-all.json`、`/tmp/leads-watch.json`、`/tmp/leads-email.json`，不分州與分類。線索超過 40 條時，再派一位 L2，兩人對半分 | 依線索類型看 1～4 |
| S（每天） | 社群與補缺：一定要搜 Threads（關鍵字見 SOURCES.md 第 5 段），另外 Instagram、Facebook、TikTok、Reddit、小紅書；地區以昆士蘭（QLD）為主，加上今天輪替的州（星期一、四：NSW＋ACT／星期二、五：VIC＋TAS／星期三、六：WA＋SA＋NT／星期日：所有州「下一個週末」的活動）；星期三另外整理 Woolworths、ALDI、IGA 新一週型錄重點；優先補 gaps 標「偏少」的分類與州 | 1～5 |

每位研究員的任務：
1. **L 先看 `leads-watch.json`**（官方頁面新出現的內容，最可能是新活動），再看 RSS 與電子報線索，挑跟網站相關、近期有效的；**S 從社群找線索**，社群貼文只是線索。
2. **到官方頁面確認**：用 WebFetch 打開主辦單位／品牌／政府的官方頁面，看到 2026 年日期、價格、地點才收。每位研究員每天至少實際打開 8 個官方來源，不能只靠搜尋結果。Threads 或其他社群的連結只有在搜尋結果或打開的頁面裡實際看到、內容就是這一筆時，才可以放進 sources（kind 填 `social`，platform 填 `Threads` 等），絕對不要自己拼湊網址。
3. 目標每位 4–10 筆，優先補 gaps 標「偏少」的分類與州，以及免費或打工度假族會想去的。對象不是打工度假者的（長者、親子、家庭長住方案、豪華套裝、小眾展覽，見 tools/SCHEMA.md「收錄規則」）不要交，查不到官方證據也不要交。
4. 依 `tools/SCHEMA.md` 的格式（category 照「分類」表），把新項目寫成 JSON 陣列到 `/tmp/new-<代號>.json`，用 python3 json.load 檢查。符合 SCHEMA.md「熱門標記」規則的項目加上 `"hot": true`，其他項目省略。
5. 找到新的可靠官方活動頁（清單裡沒有的，最好是會常常更新的 what's on、events、deals 頁面），寫在 `/tmp/sources-<代號>.txt`，一行一個，格式照 SOURCES.md 最下面「新增來源」。加進清單後，自動蒐集隔天起就會每天幫忙看這一頁有沒有新內容。

WebSearch 次數用完時，改用 WebFetch 直接打開 SOURCES.md 裡的官方頁面繼續找，不要停在半路。

研究員都完成後，把所有 `/tmp/sources-*.txt` 裡不重複的網站加到 `tools/SOURCES.md` 的「新增來源」（已經在清單上的網域不要再加），跟資料一起 commit。

## 4. 獨立查證新項目
把所有 `/tmp/new-*.json` 合併成 `/tmp/new.json`。另外派一位（多於 20 筆就兩位、多於 40 筆就三位）**沒參與蒐集**的查證員子代理，依 `tools/VERIFY.md` 逐筆查證，結果寫到 `/tmp/new-verdicts.json`。然後：
`node tools/daily.js add /tmp/new.json /tmp/new-verdicts.json`
只有 ok／fix 的會加進去，重複的自動跳過（同 id、同標題，或和現有項目是同一個優惠：同州、日期重疊、同官方網域、名稱或金額很像）。接著執行 `node tools/daily.js dupes`：列出的疑似重複如果真的是同一個優惠，在 `data/aliases.json` 加上「舊 id → 保留的 id」（保留 `added` 較早的那筆；建置時會自動把舊的那筆的來源併過去並移除，舊分享連結和收藏也會打開保留的那筆）；確定是不同活動的，加進 `tools/dupes.js` 的 `NOT_DUPES`。新增後執行 `grep -c '"hot": true' data/items.json`，超過 20 筆時，移除今天新增項目中較不具代表性者的 `"hot": true`，使全站不超過 20 筆。

## 5. 檢查、上線
1. `node tools/daily.js stamp`，再 `node build.js`（會檢查每一筆的格式，有錯就修到沒錯）。
2. 保護機制：今天結束時的筆數比第 0 步少超過 40%，或少於 30 筆，就**不要上線**，回報原因。
3. 用繁體中文 commit（包含 data/items.json 和 tools/SOURCES.md）。最後這個 commit 的訊息一定要用「每日更新 M/D：新增 N、…」開頭（例如「每日更新 10/9：新增 6、下架 3、修正 4」，沒有新增也寫「新增 0」），補跑檢查和每日報告都靠它判斷今天是否完成。推送前先執行 `git pull --rebase origin main` 拉最新版本（每天 06:30 GitHub Actions「每日自動整理」也會推送下架結果），再推送到 `main`。拉的時候發生衝突，就執行 `git rebase --abort`，改用本節第 5 點。推送被拒絕時，再拉一次、推一次；還是失敗，同樣改用第 5 點。Cloudflare Pages 會自動建置，約 1–2 分鐘。
4. 等 2 分鐘後用 WebFetch 打開 https://au-deals-map.pages.dev ，確認頁面原始碼裡的 `"updated":"今天日期"` 已經出現。
5. 推送被擋時不要用其他方法繞過：推到 `daily-<日期>` 分支並開 Pull Request 到 main，在回報裡附上連結請 Rick 合併。

## 6. 回報（推播到 Rick 手機，繁體中文、台灣用語、簡短）
- 今天：新增幾筆（列出標題＋州）、下架幾筆、修正幾筆、目前共幾筆
- 研究員交來 N 筆，查證通過 M 筆（讓 Rick 判斷研究員改用 haiku 後品質有沒有下降）
- 自動線索：RSS 線索幾條、官方頁面新內容幾頁、因官方網址找不到而重查幾筆，其中有幾筆變成新項目
- 內容充實度：`node tools/daily.js gaps` 還偏少的分類與州；今天新增了幾個資訊來源
- 有 Threads 線索並查證通過的項目，標明「來自 Threads」
- 被擋的來源、查不到或要人工確認的地方

## 英日韓翻譯（不用做任何事）
推送到 `main` 後，GitHub Actions「自動翻譯」會把今天新增、修正的項目翻成英文、日文、韓文並推送 `i18n/*.json`（約 1–5 分鐘，Cloudflare 會再上線一次）。每日任務**不用翻譯、不要改 `i18n/` 的檔案**；`node build.js` 印出的「缺翻譯的段落」是正常的，推送後會自動補上。

## 不要做的事
- 不要動 Rick 電腦上的桌面資料夾（只在雲端更新；他說「同步」時才更新資料夾）。
- 不要改網站設計、統計資料庫（D1）或統計密碼；不要動 `i18n/`、`.github/workflows/translate.yml`。
- 不要登入任何網站、不要送出表單、不要繞過 robots.txt、驗證碼或付費牆；被擋就換別的公開來源。
- 不要收線上限定的超市優惠、抽獎、成人或賭博相關內容。

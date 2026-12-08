# 基準測試

這一頁的瀏覽器數字來自 `npm run bench`，表中的數字是各條件所有執行的範圍，寫法與目前的狀態見下面的「數字怎麼寫」。Node 微量測（`npm run bench:micro`，腳本是 `bench/micro.ts`）不經過 summary，它的數字不寫進本頁；ADR 0001 到 0003 裡的微量測也是它量的。

## 數字怎麼寫

本頁的數字不是任何一次量測的中位數，而是範圍：同一個條件的所有執行，取最小值到最大值。括號裡的「N 次」是執行次數。

**目前狀態。** 本頁的表格由 `npm run bench:write` 產生，數字取自 `bench/snapshot.json`，不要手改。目前的 snapshot 記錄的是 [重跑全部表格](#重跑全部表格) 那 18 組命令，共 18 個結果檔、78 筆執行。表格的條件與範圍可以用 `npm run bench:summary` 對照。

- **來源。** 表格由工具產生，不手抄。流程分三步：
  1. `npm run bench:publish`：讀取 `bench/results/*.json`，依條件分組、算出範圍，寫入 `bench/snapshot.json`。有結果沒有版本記錄，或版本來自未提交的改動，就拒絕並且什麼都不寫。
  2. `npm run bench:write`：依 `bench/snapshot.json` 重新產生表格。每個表格由文件裡的 bench:begin 與 bench:end 標記包住，開頭那一行的 JSON 寫的是要列哪些條件。標記之間的內容由工具覆寫，不要手改。
  3. `npm run lint:bench`：檢查文件裡的表格與 snapshot 是否一致。`npm run lint` 會跑它。

  `npm run bench:summary` 列出所有條件的範圍，用來檢查結果；它的輸出不要直接貼進文件。`bench/results/` 裡的 `.md` 結果檔是單次量測的中位數，不要從它抄。
- **條件。** 兩次執行只有在下面這些都相同時，才會放在同一列：程式版本、量測方式（填到幾行、預熱上限、量測秒數、量測中是否換搜尋字）、CPU 降速、行/秒，以及實際生效的策略與其他參數（`--params` 與設定本身的值合併後，預設值也算在內）。
- **一次量測與一次執行。** 一次 `npm run bench` 是一次量測，會對每個設定跑 `--runs` 次（預設 3）。範圍取的是所有執行，不是量測的平均。
- **範圍不是信賴區間。** 範圍寬，表示執行之間的變動大。比較兩列時要看範圍是否重疊，不要只看一個數字；執行次數少的列尤其如此。
- **程式版本。** 新的結果檔會記錄執行當時的程式版本（git commit；工作區有未提交的改動會標出來），summary 會把不同版本分開列。`bench:publish` 只收版本是乾淨 commit 的結果。同一列的數字只來自一個版本：如果同一個條件在兩個版本都有結果，`bench:write` 會因為找到不只一組而失敗，要先處理。
- **符號。**
  - ‡ 有執行沒有達到 `--fill`（預熱到上限時 buffer 還沒到目標），量測是在較小的 buffer 上進行的。
  - § 有執行在量測段結束後沒有收到足夠的推送，幀數可能不完整。
  - † 有執行的頁面太忙沒有回應，heap 是在沒有強制 GC 的情況下讀到的，含尚未回收的垃圾。
- **預熱與睡眠。** 預熱用牆鐘時間計算。量測前電腦睡眠過的執行，預熱會超過上限加 5 秒，這種執行判為疑似睡眠。`bench:publish` 把它們整筆排除（所有欄位都不計），並在該列的次數後面註明「另 N 次疑似睡眠已排除」。只拿掉預熱欄位不夠：睡眠對其他欄位的影響沒有驗證過，所以整筆不計，比較保守。量測段中途的睡眠目前偵測不到。
- **到 5 萬行。** 沒有到達 5 萬行的執行不計入範圍，括號裡註明幾次。
- **Node 微量測不在這裡。** `bench:micro` 不寫結果檔，也不經過 summary，所以它的數字不寫進本頁。要看數字，在本機執行 `npm run bench:micro`。
- **日期與時間戳不寫進文件。** 這一頁與其他文件都不寫日期（`npm run lint:docs` 會檢查）。

## 重跑全部表格

表格要更新時，在乾淨的 commit 上依序跑下面 18 組命令（共 78 次執行），再執行 `npm run bench:publish` 與 `npm run bench:write`。結果檔寫到 `bench/results/`，不進版控。如果 `bench/results/` 裡有沒有版本記錄的舊檔，`bench:publish` 會拒絕，要先移到別的資料夾。

```bash
npm run bench -- --fill 60000 --only 全部 --params 'reactivity=deep&write=each&buffer=unbounded&render=all&filter=computed'
npm run bench -- --fill 60000 --only 全部 --params 'reactivity=deep&write=each&buffer=unbounded&render=all&filter=computed' --cpu-throttle 4
npm run bench -- --fill 60000 --only 全部 --params 'write=each&buffer=unbounded&render=all&filter=computed'
npm run bench -- --fill 60000 --only 全部 --params 'reactivity=deep'
npm run bench -- --fill 60000 --only write --params 'render=all'
npm run bench -- --fill 60000 --only 全部 --params 'render=all'
npm run bench -- --fill 60000 --only 全部 --params 'write=each'
npm run bench -- --fill 60000 --only 全部
npm run bench -- --rates 10000 --only 全部 --params 'rows=fixed'
npm run bench -- --rates 10000 --only 全部
npm run bench -- --rates 10000 --only filter
npm run bench -- --rates 10000 --only 全部 --params 'show=error,warn&q=timeout'
npm run bench -- --rates 10000 --only filter --params 'show=error,warn&q=timeout'
npm run bench -- --rates 10000 --only 全部 --params 'show=error,warn&q=timeout' --cpu-throttle 4
npm run bench -- --rates 10000 --only filter --params 'show=error,warn&q=timeout' --cpu-throttle 4
npm run bench -- --rates 10000 --only 全部 --search-every 5
npm run bench -- --rates 10000 --only parse --search-every 5
npm run bench -- --rates 10000 --only parse --params 'show=error,warn&q=timeout' --cpu-throttle 4
```

## 量測方式

```bash
npx playwright install chromium   # 只有第一次需要
npm run bench                     # 每秒 1,000 與 10,000 行，各跑 3 次
npm run bench -- --cpu-throttle 4 # 模擬較慢的裝置
npm run bench -- --rates 10000 --search-every 5   # 量測段內每 5 秒換一次搜尋字
npm run bench -- --rates 10000 --duration 10 --runs 1
npm run bench -- --only render    # 只跑名稱包含 render 的設定
```

Node 微量測（buffer、virtualizer、filter、errors）不需要瀏覽器，用另一個指令：

```bash
npm run bench:micro                  # 四節全部跑，輸出 Markdown
npm run bench:micro -- --only filter # 只跑其中一節
```

腳本在 `bench/micro.ts`。`scripts/register.mjs` 讓 Node 認得 `@/` 別名與不含副檔名的 import，`npm run bench:micro` 會用到它。`npm run bench` 直接用 Node 執行 `bench/run.ts`，不需要這個載入器。

`bench/run.ts` 以 bench 模式 build app、啟動伺服器，再用 Playwright 驅動 Chromium：

- log 來源使用固定的 seed（42），每次執行看到的行都一樣。
- 每次執行都開新的瀏覽器 context，按下「開始」後分成兩段：
  1. **預熱**：等 buffer 填到 `--fill` 行（預設 300,000），最多等 `--warmup-max` 秒（預設 90）。來源每秒 1,000 行時要 300 秒才填得滿，所以這個速度的結果在預設的 90 秒上限下會標 ‡；要量到 30 萬行，可以把 `--warmup-max` 加到 300 以上，或只跑 10,000 行/秒。
  2. **量測**：預熱結束後量 30 秒（`--duration`）。只計入這段的幀時間、long task 與寫入速率。前段的 buffer 還小，每一幀都很便宜；從空的 buffer 開始量，這段會把平均值拉低，看不出 buffer 變大後的成本。
- 基準、響應式、寫入、虛擬列表四節用 `--fill 60000`，起點是 6 萬行。直覺寫法（五項策略都是直覺寫法）追不上來源：1,000 行/秒時，預熱 90 秒只累積到 25,355 到 26,105 行（見「基準」一節的表）。要填到 30 萬行遠超過上限。這四節的數字是「從 6 萬行開始的 30 秒」，和篩選一節（30 萬行）不能直接比較。
- 量測段內 buffer 還在長。10,000 行/秒時 30 秒會長到 30 萬行上限，所以表中的「量測開始時緩衝」是量測段的起點，不是固定的長度。
- `--search-every N`（預設不換）：量測段內每 N 秒換一次搜尋字，依序是 `timeout`、`error`、`warn`、清除，循環使用。換字的時間在量測段之內；最後一次換字在結尾之前，不會落在段外。凡是表格前面寫「每 5 秒換搜尋字」的，都是這個條件。
- 機器是 Apple M1 × 8（macOS，Darwin 25.4.0），瀏覽器是 Chromium 159.0.8154.6（headless），視窗 1440×900。
- 執行期間效能面板是開著的。它每 500 ms 更新一次，也算在量測範圍內。
- 原始輸出寫到 `bench/results/`，不進版控。每次執行的數字寫進 `.json`；`.md` 是單次量測的中位數，只供單次檢視。
- **執行時電腦不能睡眠。** 預熱用牆鐘時間計算，睡眠時間會被算進預熱。macOS 上 `npm run bench` 會自己用 `caffeinate` 防止閒置睡眠，程式結束時會收掉；合上螢幕蓋這類的睡眠不一定擋得住。其他系統沒有這個保護，長時間執行要自己設定。睡眠偵測只看預熱（見「預熱與睡眠」）。量測段用頁面時間計算。

| 欄位 | 意義 |
| --- | --- |
| 量測開始時緩衝 | 量測段開始時 buffer 的行數。buffer 的上限約 30 萬行，到 33 萬行時一次丟回 30 萬，所以在 30 萬出頭就是穩態。 |
| 預熱 | 按下開始到量測段開始的時間。 |
| 幀數 | 量測段內的動畫幀數。60 Hz 螢幕上 30 秒的理想值是 1,800，少掉的就是掉幀。 |
| 幀 p50 / p95 | 量測段內相鄰動畫幀之間的時間。16.7 ms 代表每一幀都有繪製。p95 是 95% 的幀間隔都不超過的值，最慢的 5% 從這裡開始。 |
| 最長幀 | 量測段內相鄰兩幀之間最長的間隔。 |
| Long task | 量測段內超過 50 ms 的主執行緒工作（`PerformanceObserver`，僅 Chromium）：次數與總時間。 |
| JS heap | 量測段結束後的 `performance.memory.usedJSHeapSize`，頁面還回應時先做強制 GC（Chromium 以 `--js-flags=--expose-gc` 啟動）。頁面太忙沒有回應時，改用最後推送的快照並標 †，數字含尚未回收的垃圾。 |
| DOM 節點 | 量測段結束時的 `document.getElementsByTagName('*').length`。 |
| 實際寫入（行/秒） | 量測段內進入 log buffer 的速率。來源每秒提供 `--rates` 行；主執行緒跟不上時，其餘的行還在 worker 的訊息佇列裡等待，速率就會低於來源。 |
| 到 5 萬行 | 從開始串流算起，buffer 到達 50,000 行的時間，也就是安全機制會停止來源的時間點（量測時 `guard=off`，來源不會停止）。沒有到達的執行不計入範圍。 |

## 基準：全部使用直覺寫法

這時只有直覺寫法：深層響應式陣列、每行 `push` 一次、不設上限、每一行都用 `v-for` 渲染、篩選用 `computed` 跑過整個陣列。

```bash
npm run bench -- --fill 60000 --only 全部 --params 'reactivity=deep&write=each&buffer=unbounded&render=all&filter=computed'
npm run bench -- --fill 60000 --only 全部 --params 'reactivity=deep&write=each&buffer=unbounded&render=all&filter=computed' --cpu-throttle 4
```

沒有 CPU 降速：

<!-- bench:begin {"first":"行/秒（次數）","cols":["buffer","warmup","frames","p50","p95","max","longTasks","heap","dom","write","guard"],"rows":[{"label":"1,000","match":{"fill":60000,"warmupMax":90,"duration":30,"searchEvery":0,"throttle":"1","rate":1000,"reactivity":"deep","write":"each","buffer":"unbounded","render":"all","filter":"computed","parse":"worker","extras":{}}},{"label":"10,000","match":{"fill":60000,"warmupMax":90,"duration":30,"searchEvery":0,"throttle":"1","rate":10000,"reactivity":"deep","write":"each","buffer":"unbounded","render":"all","filter":"computed","parse":"worker","extras":{}}}]} -->
| 行/秒（次數） | 量測開始時緩衝 | 預熱（秒） | 幀數 | 幀 p50（ms） | 幀 p95（ms） | 最長幀（ms） | Long task（次數 / ms） | JS heap（MB） | DOM 節點 | 實際寫入（行/秒） | 到 5 萬行（秒） |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1,000（3 次） | 25,355–26,105 ‡ | 90 | 59–66 | 416.7–450.0 | 666.7–966.6 | 900–1,267 | 0 / 0 | 418–682 † | 169,927–176,261 | 97–109 | 未到 |
| 10,000（3 次） | 60,050–60,058 | 75–82 | 16–17 | 1,483.4–1,683.3 | 2,666.5–4,133.2 | 2,667–4,133 | 0 / 0 | 520–842 † | 406,802–412,831 | 262–284 | 43.8–52.9 |

‡ 有執行沒有達到 `--fill`（預熱到上限時 buffer 還沒到目標），量測是在較小的 buffer 上進行的。
† 有執行的頁面太忙沒有回應，heap 是在沒有強制 GC 的情況下讀到的，含尚未回收的垃圾。
<!-- bench:end -->

CPU 降速 4 倍：

<!-- bench:begin {"first":"行/秒（次數）","cols":["buffer","warmup","frames","p50","p95","max","longTasks","heap","dom","write","guard"],"rows":[{"label":"1,000","match":{"fill":60000,"warmupMax":90,"duration":30,"searchEvery":0,"throttle":"4","rate":1000,"reactivity":"deep","write":"each","buffer":"unbounded","render":"all","filter":"computed","parse":"worker","extras":{}}},{"label":"10,000","match":{"fill":60000,"warmupMax":90,"duration":30,"searchEvery":0,"throttle":"4","rate":10000,"reactivity":"deep","write":"each","buffer":"unbounded","render":"all","filter":"computed","parse":"worker","extras":{}}}]} -->
| 行/秒（次數） | 量測開始時緩衝 | 預熱（秒） | 幀數 | 幀 p50（ms） | 幀 p95（ms） | 最長幀（ms） | Long task（次數 / ms） | JS heap（MB） | DOM 節點 | 實際寫入（行/秒） | 到 5 萬行（秒） |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1,000（3 次） | 13,555–13,603 ‡ | 90 | 35–43 | 716.6–833.3 | 783.3–1,633.2 | 817–2,350 | 26–85 / 11,705–30,329 | 204–279 † | 91,984–94,372 | 57–70 | 未到 |
| 10,000（3 次） | 35,521–37,561 ‡ | 90 | 9–10 | 3,050.0–3,333.2 | 3,383.3–4,149.8 | 3,383–4,150 | 0 / 0 | 371–517 † | 241,003–250,022 | 142–166 | 未到 |

‡ 有執行沒有達到 `--fill`（預熱到上限時 buffer 還沒到目標），量測是在較小的 buffer 上進行的。
† 有執行的頁面太忙沒有回應，heap 是在沒有強制 GC 的情況下讀到的，含尚未回收的垃圾。
<!-- bench:end -->

數字說明：

- 寫入速率遠低於來源。1,000 行/秒時，量測段的寫入速率是 97 到 109 行/秒，量測開始時 buffer 只有 25,355 到 26,105 行，3 次都沒有達到 6 萬行（表中的 ‡）。10,000 行/秒時是 262 到 284 行/秒。buffer 越大，每次更新越慢，寫入速率也跟著下降。
- 1,000 行/秒、沒有降速時，幀 p50 是 416.7 到 450.0 ms，30 秒只有 59 到 66 幀（理想是 1,800）。long task 都是 0 次。Long Tasks API 的計時不包含樣式、排版與繪製的時間，所以幀慢的原因不一定顯示在 long task 裡。
- 10,000 行/秒、沒有降速時，30 秒只有 16 到 17 幀，幀 p95 是 2,666.5 到 4,133.2 ms。
- CPU 降速 4 倍時，1,000 行/秒的 3 次執行，量測開始時 buffer 都只有 13,555 到 13,603 行；10,000 行/秒的 3 次是 35,521 到 37,561 行。兩者都沒有到達 6 萬行。10,000 行/秒、降速時，幀 p50 是 3,050.0 到 3,333.2 ms，寫入速率 142 到 166 行/秒。
- DOM 節點數跟著 buffer 增加。buffer 沒有上限，DOM 只會一直變大。
- JS heap 的列都有 †（頁面太忙、沒有做強制 GC），含尚未回收的垃圾，不比較。

## 把 buffer 移出 Vue 的響應式

`reactivity=shallow`（預設）把行放在原地修改的一般 `LogBuffer` 裡；元件只在一個 `shallowRef` 版本號改變時重新渲染。`reactivity=deep` 是基準：`ref<LogLine[]>`，每個行物件都會包成 Proxy，每次 `push` 都經過依賴追蹤。

兩列之間只有 `reactivity` 不同。這一節分兩組量測：先是 `render=all`（每一行都渲染，其他策略仍是直覺寫法），再是 `render=virtual`（預設）。

### render=all

deep 那列的設定與上一節的基準相同（`reactivity=deep`，其他策略都是直覺寫法），數字取自同一個條件的所有執行。shallow 那列是 `write=each&buffer=unbounded&render=all&filter=computed`，響應式用預設的 shallow。

```bash
npm run bench -- --fill 60000 --only 全部 --params 'write=each&buffer=unbounded&render=all&filter=computed'
```

<!-- bench:begin {"first":"設定（次數）","cols":["rate","buffer","warmup","frames","p50","p95","max","longTasks","heap","dom","write","guard"],"rows":[{"label":"deep","match":{"fill":60000,"warmupMax":90,"duration":30,"searchEvery":0,"throttle":"1","rate":1000,"reactivity":"deep","write":"each","buffer":"unbounded","render":"all","filter":"computed","parse":"worker","extras":{}}},{"label":"shallow","match":{"fill":60000,"warmupMax":90,"duration":30,"searchEvery":0,"throttle":"1","rate":1000,"reactivity":"shallow","write":"each","buffer":"unbounded","render":"all","filter":"computed","parse":"worker","extras":{}}},{"label":"deep","match":{"fill":60000,"warmupMax":90,"duration":30,"searchEvery":0,"throttle":"1","rate":10000,"reactivity":"deep","write":"each","buffer":"unbounded","render":"all","filter":"computed","parse":"worker","extras":{}}},{"label":"shallow","match":{"fill":60000,"warmupMax":90,"duration":30,"searchEvery":0,"throttle":"1","rate":10000,"reactivity":"shallow","write":"each","buffer":"unbounded","render":"all","filter":"computed","parse":"worker","extras":{}}}]} -->
| 設定（次數） | 行/秒 | 量測開始時緩衝 | 預熱（秒） | 幀數 | 幀 p50（ms） | 幀 p95（ms） | 最長幀（ms） | Long task（次數 / ms） | JS heap（MB） | DOM 節點 | 實際寫入（行/秒） | 到 5 萬行（秒） |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| deep（3 次） | 1,000 | 25,355–26,105 ‡ | 90 | 59–66 | 416.7–450.0 | 666.7–966.6 | 900–1,267 | 0 / 0 | 418–682 † | 169,927–176,261 | 97–109 | 未到 |
| shallow（3 次） | 1,000 | 28,305–29,656 ‡ | 90 | 73–87 | 333.3–350.1 | 466.6–683.3 | 483–867 | 0 / 0 | 247–459 † | 194,309–204,245 | 120–145 | 未到 |
| deep（3 次） | 10,000 | 60,050–60,058 | 75–82 | 16–17 | 1,483.4–1,683.3 | 2,666.5–4,133.2 | 2,667–4,133 | 0 / 0 | 520–842 † | 406,802–412,831 | 262–284 | 43.8–52.9 |
| shallow（3 次） | 10,000 | 60,020–60,062 | 50–57 | 20–23 | 1,266.6–1,316.6 | 1,749.9–3,583.2 | 2,083–3,583 | 0 / 0 | 975–1,300 † | 418,834–427,860 | 331–379 | 29.4–34.9 |

‡ 有執行沒有達到 `--fill`（預熱到上限時 buffer 還沒到目標），量測是在較小的 buffer 上進行的。
† 有執行的頁面太忙沒有回應，heap 是在沒有強制 GC 的情況下讀到的，含尚未回收的垃圾。
<!-- bench:end -->

數字說明：

- 在 `render=all` 下，shallow 的幀數與 p50 都比 deep 好，兩種速率下幀數的範圍都沒有重疊（1,000 行/秒：deep 59 到 66 幀，shallow 73 到 87 幀；10,000 行/秒：deep 16 到 17 幀，shallow 20 到 23 幀）。但 p95 的範圍有重疊，而且兩組的起點緩衝不同：1,000 行/秒時 deep 是 25,355 到 26,105 行，shallow 是 28,305 到 29,656 行。所以不能把全部差距歸給響應式。
- 寫入速率在 10,000 行/秒時，deep 是 262 到 284 行/秒，shallow 是 331 到 379 行/秒，範圍沒有重疊。1,000 行/秒時也一樣：deep 是 97 到 109 行/秒，shallow 是 120 到 145 行/秒。
- 這一組的主要成本是渲染每一行。下一節 `render=virtual` 的表（其他策略是預設）裡，shallow 在 1,000 行/秒時的幀數是 1,782 到 1,799。

### render=virtual（預設）

```bash
npm run bench -- --fill 60000 --only 全部 --params 'reactivity=deep'
```

shallow 那列是預設的 `reactivity=shallow` 加上其他預設策略，與「虛擬列表」一節的 virtual 列是同一組條件。

<!-- bench:begin {"first":"設定（次數）","cols":["rate","buffer","warmup","frames","p50","p95","max","longTasks","heap","dom","write","guard"],"rows":[{"label":"deep","match":{"fill":60000,"warmupMax":90,"duration":30,"searchEvery":0,"throttle":"1","rate":1000,"reactivity":"deep","write":"batched","buffer":"capped","render":"virtual","filter":"index","parse":"worker","extras":{}}},{"label":"shallow","match":{"fill":60000,"warmupMax":90,"duration":30,"searchEvery":0,"throttle":"1","rate":1000,"reactivity":"shallow","write":"batched","buffer":"capped","render":"virtual","filter":"index","parse":"worker","extras":{}}},{"label":"deep","match":{"fill":60000,"warmupMax":90,"duration":30,"searchEvery":0,"throttle":"1","rate":10000,"reactivity":"deep","write":"batched","buffer":"capped","render":"virtual","filter":"index","parse":"worker","extras":{}}},{"label":"shallow","match":{"fill":60000,"warmupMax":90,"duration":30,"searchEvery":0,"throttle":"1","rate":10000,"reactivity":"shallow","write":"batched","buffer":"capped","render":"virtual","filter":"index","parse":"worker","extras":{}}}]} -->
| 設定（次數） | 行/秒 | 量測開始時緩衝 | 預熱（秒） | 幀數 | 幀 p50（ms） | 幀 p95（ms） | 最長幀（ms） | Long task（次數 / ms） | JS heap（MB） | DOM 節點 | 實際寫入（行/秒） | 到 5 萬行（秒） |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| deep（3 次） | 1,000 | 60,255–60,455 | 61 | 606–854 | 33.3–50.0 | 66.7–83.4 | 100–233 | 173–266 / 9,609–15,713 | 64 | 579–580 | 995–997 | 50.0 |
| shallow（3 次） | 1,000 | 60,105–60,354 | 61 | 1,782–1,799 | 16.7 | 16.7–16.8 | 33–167 | 0–1 / 0–166 | 22 | 578–579 | 1,000–1,001 | 50.0 |
| deep（3 次） | 10,000 | 67,555–68,060 | 7 | 201–214 | 100.0–133.3 | 349.9–383.4 | 583–667 | 166–193 / 25,103–27,174 | 105–116 | 453–456 | 9,721–9,737 | 5.0 |
| shallow（3 次） | 10,000 | 67,549–68,060 | 7 | 1,798–1,800 | 16.7 | 16.7–16.8 | 17–50 | 0–1 / 0–52 | 65 | 574–576 | 9,997–10,008 | 5.0 |
<!-- bench:end -->

數字說明：

- 這一組的差別很清楚。1,000 行/秒時，deep 只有 606 到 854 幀（shallow 是 1,782 到 1,799），p50 是 33.3 到 50.0 ms。10,000 行/秒時，deep 只有 201 到 214 幀，p50 是 100.0 到 133.3 ms，long task 總時間是 25,103 到 27,174 ms，佔了量測段的大部分時間。
- 寫入速率都接近來源：1,000 行/秒時 deep 是 995 到 997 行/秒，shallow 是 1,000 到 1,001；10,000 行/秒時 deep 是 9,721 到 9,737，shallow 是 9,997 到 10,008。資料進得來，畫面跟不上。
- 多出來的時間是主執行緒上的工作（long task），不是畫更多節點。虛擬列表下，兩種響應式的 DOM 節點數都在 453 到 580 之間。
- 原因還沒分開：是 Proxy 與依賴追蹤，還是垃圾回收，目前沒有辦法區分。這組只在 M1 上量過，沒有 CPU 降速。
- 結論：`render=all` 時，渲染每一行是主要成本，shallow 只能改善一部分。虛擬列表把渲染降到幾百個節點之後，響應式就是主要成本，所以用了虛擬列表也不能改用 deep。

## 每幀批次寫入

`write=batched`（預設）先把收到的行排隊，在下一個動畫幀寫入；沒有幀時（背景分頁完全沒有）250 ms 後寫入；或等待中的行達到 10,000 行時立刻寫入。`write=each` 是基準：每一行到達就寫入，worker 的每則訊息各自觸發一次更新。

列之間只有 `write` 不同。兩者的響應式都是 shallow、篩選都是 index。這一節先看 `render=all`，再看 `render=virtual`（預設）。

### render=all

渲染都是 `render=all`。batched 那列與「虛擬列表」一節的 all 是同一組條件。

```bash
npm run bench -- --fill 60000 --only write --params 'render=all'
npm run bench -- --fill 60000 --only 全部 --params 'render=all'
```

<!-- bench:begin {"first":"設定（次數）","cols":["rate","buffer","warmup","frames","p50","p95","max","longTasks","heap","dom","write","guard"],"rows":[{"label":"each","match":{"fill":60000,"warmupMax":90,"duration":30,"searchEvery":0,"throttle":"1","rate":1000,"reactivity":"shallow","write":"each","buffer":"capped","render":"all","filter":"index","parse":"worker","extras":{}}},{"label":"batched","match":{"fill":60000,"warmupMax":90,"duration":30,"searchEvery":0,"throttle":"1","rate":1000,"reactivity":"shallow","write":"batched","buffer":"capped","render":"all","filter":"index","parse":"worker","extras":{}}},{"label":"each","match":{"fill":60000,"warmupMax":90,"duration":30,"searchEvery":0,"throttle":"1","rate":10000,"reactivity":"shallow","write":"each","buffer":"capped","render":"all","filter":"index","parse":"worker","extras":{}}},{"label":"batched","match":{"fill":60000,"warmupMax":90,"duration":30,"searchEvery":0,"throttle":"1","rate":10000,"reactivity":"shallow","write":"batched","buffer":"capped","render":"all","filter":"index","parse":"worker","extras":{}}}]} -->
| 設定（次數） | 行/秒 | 量測開始時緩衝 | 預熱（秒） | 幀數 | 幀 p50（ms） | 幀 p95（ms） | 最長幀（ms） | Long task（次數 / ms） | JS heap（MB） | DOM 節點 | 實際寫入（行/秒） | 到 5 萬行（秒） |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| each（3 次） | 1,000 | 32,956–33,601 ‡ | 90 | 166–185 | 149.9–166.6 | 266.7–283.3 | 367–600 | 0 / 0 | 197–463 † | 119,673–122,983 | 206–237 | 未到 |
| batched（3 次） | 1,000 | 60,956–61,155 | 66–70 | 6–9 | 2,933.2–4,499.9 | 4,366.5–5,533.1 | 4,367–5,533 | 11–18 / 29,201–29,776 | 947–1,219 † | 501,565–525,678 | 898–1,008 | 51.5–52.4 |
| each（3 次） | 10,000 | 60,054–61,555 | 24–25 | 88–92 | 266.6–266.7 | 550.0–633.3 | 633–1,233 | 0 / 0 | 438–661 † | 211,154–216,966 | 1,197–1,245 | 16.5–17.1 |
| batched（3 次） | 10,000 | 61,055–70,553 | 8–10 | 11–12 | 1,150.0–1,550.0 | 4,116.5–9,716.3 | 4,117–9,716 | 8–14 / 11,301–14,766 | 544–875 † | 539,264–569,345 | 2,783–3,222 | 6.1–6.7 |

‡ 有執行沒有達到 `--fill`（預熱到上限時 buffer 還沒到目標），量測是在較小的 buffer 上進行的。
† 有執行的頁面太忙沒有回應，heap 是在沒有強制 GC 的情況下讀到的，含尚未回收的垃圾。
<!-- bench:end -->

數字說明：

- 1,000 行/秒時，each 的寫入速率是 206 到 237 行/秒，batched 是 898 到 1,008 行/秒，幾乎跟上來源。但 batched 的幀 p95 是 4,366.5 到 5,533.1 ms，each 是 266.7 到 283.3 ms。兩者的範圍沒有重疊，batched 的差距很大。
- 10,000 行/秒時，batched 寫入 2,783 到 3,222 行/秒，each 是 1,197 到 1,245 行/秒，兩者的範圍沒有重疊。幀數 each 是 88 到 92，batched 是 11 到 12；p95 each 是 550.0 到 633.3 ms，batched 是 4,116.5 到 9,716.3 ms。
- 寫入的行都留在 buffer 裡，DOM 節點數在 10,000 行/秒時，batched 是 539,264 到 569,345，each 是 211,154 到 216,966。寫入吞吐量提高了，但每一幀要處理的 DOM 跟著變大，幀時間反而更差。在 `render=all` 下，寫入越快，要畫的行就越多。
- 1,000 行/秒時，batched 的 long task 總時間是 29,201 到 29,776 ms，接近整段 30 秒；each 沒有 long task。
- 10,000 行/秒時，batched 的量測開始時 buffer 是 61,055 到 70,553 行，each 是 60,054 到 61,555 行。起點有差，但 DOM 的差距遠大於這個差距，結論不變。

### render=virtual（預設）

```bash
npm run bench -- --fill 60000 --only 全部 --params 'write=each'
npm run bench -- --fill 60000 --only 全部
```

batched 那列與「虛擬列表」一節的 virtual 列是同一組條件。

<!-- bench:begin {"first":"設定（次數）","cols":["rate","buffer","warmup","frames","p50","p95","max","longTasks","heap","dom","write","guard"],"rows":[{"label":"each","match":{"fill":60000,"warmupMax":90,"duration":30,"searchEvery":0,"throttle":"1","rate":1000,"reactivity":"shallow","write":"each","buffer":"capped","render":"virtual","filter":"index","parse":"worker","extras":{}}},{"label":"batched","match":{"fill":60000,"warmupMax":90,"duration":30,"searchEvery":0,"throttle":"1","rate":1000,"reactivity":"shallow","write":"batched","buffer":"capped","render":"virtual","filter":"index","parse":"worker","extras":{}}},{"label":"each","match":{"fill":60000,"warmupMax":90,"duration":30,"searchEvery":0,"throttle":"1","rate":10000,"reactivity":"shallow","write":"each","buffer":"capped","render":"virtual","filter":"index","parse":"worker","extras":{}}},{"label":"batched","match":{"fill":60000,"warmupMax":90,"duration":30,"searchEvery":0,"throttle":"1","rate":10000,"reactivity":"shallow","write":"batched","buffer":"capped","render":"virtual","filter":"index","parse":"worker","extras":{}}}]} -->
| 設定（次數） | 行/秒 | 量測開始時緩衝 | 預熱（秒） | 幀數 | 幀 p50（ms） | 幀 p95（ms） | 最長幀（ms） | Long task（次數 / ms） | JS heap（MB） | DOM 節點 | 實際寫入（行/秒） | 到 5 萬行（秒） |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| each（3 次） | 1,000 | 60,252–60,256 | 61 | 1,797–1,798 | 16.7 | 16.7–16.8 | 33 | 0 / 0 | 22 | 579 | 999–1,000 | 50.0 |
| batched（3 次） | 1,000 | 60,105–60,354 | 61 | 1,782–1,799 | 16.7 | 16.7–16.8 | 33–167 | 0–1 / 0–166 | 22 | 578–579 | 1,000–1,001 | 50.0 |
| each（3 次） | 10,000 | 67,533–68,534 | 7 | 1,797–1,799 | 16.7 | 16.7–16.8 | 33–50 | 0 / 0 | 65–66 | 575 | 9,996–10,001 | 5.0 |
| batched（3 次） | 10,000 | 67,549–68,060 | 7 | 1,798–1,800 | 16.7 | 16.7–16.8 | 17–50 | 0–1 / 0–52 | 65 | 574–576 | 9,997–10,008 | 5.0 |
<!-- bench:end -->

數字說明：

- 在 `render=virtual` 下，each 與 batched 看不出差別。寫入速率都接近來源：1,000 行/秒時 each 是 999 到 1,000，batched 是 1,000 到 1,001；10,000 行/秒時 each 是 9,996 到 10,001，batched 是 9,997 到 10,008。幀 p95 都是 16.7 到 16.8 ms。
- 在這次量的 1,000 與 10,000 行/秒下，`render=virtual` 時寫入方式沒有可量到的差別。在 `render=all` 下，batched 的寫入速率較高，但幀數較差（見上一小節）。
- 背景分頁（rAF 不觸發）與突發流量這次沒有量。批次寫入目前仍是預設，保留它的理由是這兩種情境，但還沒有數字支持。

## 虛擬列表

`render=virtual`（預設）用 `@tanstack/vue-virtual` 只渲染看得到的列加上上下各 20 列的 overscan，其他行只用一個元素撐出高度。`render=all` 是基準：每一行都用 `v-for` 放進 DOM。

列之間只有 `render` 不同；其他策略都是預設（shallow、batched、capped、index）。all 那列與「每幀批次寫入」一節的 batched 是同一組條件。

```bash
npm run bench -- --fill 60000 --only 全部 --params 'render=all'
npm run bench -- --fill 60000 --only 全部
```

<!-- bench:begin {"first":"渲染（次數）","cols":["rate","buffer","warmup","frames","p50","p95","max","longTasks","heap","dom","write","guard"],"rows":[{"label":"all","match":{"fill":60000,"warmupMax":90,"duration":30,"searchEvery":0,"throttle":"1","rate":1000,"reactivity":"shallow","write":"batched","buffer":"capped","render":"all","filter":"index","parse":"worker","extras":{}}},{"label":"virtual","match":{"fill":60000,"warmupMax":90,"duration":30,"searchEvery":0,"throttle":"1","rate":1000,"reactivity":"shallow","write":"batched","buffer":"capped","render":"virtual","filter":"index","parse":"worker","extras":{}}},{"label":"all","match":{"fill":60000,"warmupMax":90,"duration":30,"searchEvery":0,"throttle":"1","rate":10000,"reactivity":"shallow","write":"batched","buffer":"capped","render":"all","filter":"index","parse":"worker","extras":{}}},{"label":"virtual","match":{"fill":60000,"warmupMax":90,"duration":30,"searchEvery":0,"throttle":"1","rate":10000,"reactivity":"shallow","write":"batched","buffer":"capped","render":"virtual","filter":"index","parse":"worker","extras":{}}}]} -->
| 渲染（次數） | 行/秒 | 量測開始時緩衝 | 預熱（秒） | 幀數 | 幀 p50（ms） | 幀 p95（ms） | 最長幀（ms） | Long task（次數 / ms） | JS heap（MB） | DOM 節點 | 實際寫入（行/秒） | 到 5 萬行（秒） |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| all（3 次） | 1,000 | 60,956–61,155 | 66–70 | 6–9 | 2,933.2–4,499.9 | 4,366.5–5,533.1 | 4,367–5,533 | 11–18 / 29,201–29,776 | 947–1,219 † | 501,565–525,678 | 898–1,008 | 51.5–52.4 |
| virtual（3 次） | 1,000 | 60,105–60,354 | 61 | 1,782–1,799 | 16.7 | 16.7–16.8 | 33–167 | 0–1 / 0–166 | 22 | 578–579 | 1,000–1,001 | 50.0 |
| all（3 次） | 10,000 | 61,055–70,553 | 8–10 | 11–12 | 1,150.0–1,550.0 | 4,116.5–9,716.3 | 4,117–9,716 | 8–14 / 11,301–14,766 | 544–875 † | 539,264–569,345 | 2,783–3,222 | 6.1–6.7 |
| virtual（3 次） | 10,000 | 67,549–68,060 | 7 | 1,798–1,800 | 16.7 | 16.7–16.8 | 17–50 | 0–1 / 0–52 | 65 | 574–576 | 9,997–10,008 | 5.0 |

† 有執行的頁面太忙沒有回應，heap 是在沒有強制 GC 的情況下讀到的，含尚未回收的垃圾。
<!-- bench:end -->

數字說明：

- virtual 的 DOM 節點數在 574 到 579 之間（1 萬行/秒與 1,000 行/秒，fill 6 萬）。`render=all` 在 1,000 行/秒時是 501,565 到 525,678 個，10,000 行/秒時是 539,264 到 569,345 個。
- virtual 在兩種速度下，幀 p50 都是 16.7 ms，p95 是 16.7 到 16.8 ms。1,000 行/秒時 1,782 到 1,799 幀，10,000 行/秒時 1,798 到 1,800 幀（理想 1,800），long task 最多 1 次。
- 10,000 行/秒時，virtual 寫入 9,997 到 10,008 行/秒，幾乎等於來源；all 是 2,783 到 3,222 行/秒，幀數 11 到 12。
- JS heap 只有沒有 † 的列能比較：virtual 在 1,000 行/秒是 22 MB，在 10,000 行/秒是 65 MB。all 的列有 †，範圍很寬，不比較。

列高固定與量測列高的比較（30 萬行、10,000 行/秒、量 30 秒）：

<!-- bench:begin {"first":"列高（次數）","cols":["buffer","frames","p95","max","write","dom"],"rows":[{"label":"量測（預設）","match":{"fill":300000,"warmupMax":90,"duration":30,"searchEvery":0,"throttle":"1","rate":10000,"reactivity":"shallow","write":"batched","buffer":"capped","render":"virtual","filter":"index","parse":"worker","extras":{}}},{"label":"固定（rows=fixed）","match":{"fill":300000,"warmupMax":90,"duration":30,"searchEvery":0,"throttle":"1","rate":10000,"reactivity":"shallow","write":"batched","buffer":"capped","render":"virtual","filter":"index","parse":"worker","extras":{"rows":"fixed"}}}]} -->
| 列高（次數） | 量測開始時緩衝 | 幀數 | 幀 p95（ms） | 最長幀（ms） | 實際寫入（行/秒） | DOM 節點 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 量測（預設）（3 次） | 300,056–310,053 | 1,788–1,800 | 16.7–16.8 | 17–100 | 10,000–10,012 | 454–577 |
| 固定（rows=fixed）（3 次） | 300,020–301,535 | 1,795–1,800 | 16.7 | 17–50 | 9,995–10,001 | 574 |
<!-- bench:end -->

`rows=fixed` 用固定列高、不量測列高，也不能展開超長行（見 `src/App.vue`），只用來比較量測列高的成本。在這個條件下，兩者的幀數與 p95 範圍重疊，看不出差別。

virtualizer 本身也有成本：行數每次改變，它都會重算每一列的位置。在 Node 裡量過 30 萬行時的重算成本（`npm run bench:micro -- --only virtualizer`，數字見 [ADR 0002](adr/0002-virtualization.md)）。

## 篩選

`filter=index`（預設）用增量索引記錄符合條件的行：新進的行只檢查一次，截斷時丟掉前面一段，換條件時才整份重掃。`filter=computed` 是基準：`computed` 在每次寫入時把整個 buffer 重新過濾一次。設計見 [ADR 0003](adr/0003-filter-index.md)。

### 每次寫入的成本（Node）

`npm run bench:micro -- --only filter` 在 Node 裡量整份過濾與增量同步的成本。它不經過 summary，數字不寫進本頁（見「數字怎麼寫」）。

### 錯誤導覽的索引（Node）

`npm run bench:micro -- --only errors` 量錯誤導覽（只留 ERROR 行）的索引同步成本，同樣不寫進本頁。

### 穩態（bench，每秒 10,000 行）

每次執行先預熱到 30 萬行，再量 30 秒。條件 `show=error,warn&q=timeout` 是只顯示 ERROR 與 WARN，並搜尋 `timeout`。`index` 那一列是「全部優化」，`computed` 那一列是 `filter=computed`，其他策略都是預設。

```bash
npm run bench -- --rates 10000 --only 全部
npm run bench -- --rates 10000 --only filter
npm run bench -- --rates 10000 --only 全部 --params 'show=error,warn&q=timeout'
npm run bench -- --rates 10000 --only filter --params 'show=error,warn&q=timeout'
npm run bench -- --rates 10000 --only 全部 --params 'show=error,warn&q=timeout' --cpu-throttle 4
npm run bench -- --rates 10000 --only filter --params 'show=error,warn&q=timeout' --cpu-throttle 4
```

無條件：

<!-- bench:begin {"first":"篩選（次數）","cols":["buffer","frames","p95","max","longTasks","heap","dom","write","warmup"],"rows":[{"label":"index","match":{"fill":300000,"warmupMax":90,"duration":30,"searchEvery":0,"throttle":"1","rate":10000,"reactivity":"shallow","write":"batched","buffer":"capped","render":"virtual","filter":"index","parse":"worker","extras":{}}},{"label":"computed","match":{"fill":300000,"warmupMax":90,"duration":30,"searchEvery":0,"throttle":"1","rate":10000,"reactivity":"shallow","write":"batched","buffer":"capped","render":"virtual","filter":"computed","parse":"worker","extras":{}}}]} -->
| 篩選（次數） | 量測開始時緩衝 | 幀數 | 幀 p95（ms） | 最長幀（ms） | Long task（次數 / ms） | JS heap（MB） | DOM 節點 | 實際寫入（行/秒） | 預熱（秒） |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| index（3 次） | 300,056–310,053 | 1,788–1,800 | 16.7–16.8 | 17–100 | 0–1 / 0–57 | 64–65 | 454–577 | 10,000–10,012 | 30–31 |
| computed（3 次） | 300,018–309,055 | 1,778–1,799 | 16.7–16.8 | 33–83 | 0–2 / 0–140 | 64–65 | 453–575 | 9,989–10,002 | 30–31 |
<!-- bench:end -->

有條件（`show=error,warn&q=timeout`）：

<!-- bench:begin {"first":"篩選（次數）","cols":["throttle","buffer","frames","p95","max","longTasks","heap","dom","write","warmup"],"rows":[{"label":"index","match":{"fill":300000,"warmupMax":90,"duration":30,"searchEvery":0,"throttle":"1","rate":10000,"reactivity":"shallow","write":"batched","buffer":"capped","render":"virtual","filter":"index","parse":"worker","extras":{"q":"timeout","show":"error,warn"}}},{"label":"computed","match":{"fill":300000,"warmupMax":90,"duration":30,"searchEvery":0,"throttle":"1","rate":10000,"reactivity":"shallow","write":"batched","buffer":"capped","render":"virtual","filter":"computed","parse":"worker","extras":{"q":"timeout","show":"error,warn"}}},{"label":"index","match":{"fill":300000,"warmupMax":90,"duration":30,"searchEvery":0,"throttle":"4","rate":10000,"reactivity":"shallow","write":"batched","buffer":"capped","render":"virtual","filter":"index","parse":"worker","extras":{"q":"timeout","show":"error,warn"}}},{"label":"computed","match":{"fill":300000,"warmupMax":90,"duration":30,"searchEvery":0,"throttle":"4","rate":10000,"reactivity":"shallow","write":"batched","buffer":"capped","render":"virtual","filter":"computed","parse":"worker","extras":{"q":"timeout","show":"error,warn"}}}]} -->
| 篩選（次數） | CPU 降速 | 量測開始時緩衝 | 幀數 | 幀 p95（ms） | 最長幀（ms） | Long task（次數 / ms） | JS heap（MB） | DOM 節點 | 實際寫入（行/秒） | 預熱（秒） |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| index（3 次） | 無 | 300,056–309,558 | 1,799–1,800 | 16.8 | 17–33 | 0 / 0 | 55–56 | 547–612 | 9,990–9,998 | 30–31 |
| computed（3 次） | 無 | 300,055–309,557 | 1,791–1,795 | 16.8 | 33 | 0 / 0 | 49–51 | 564–620 | 10,000–10,002 | 30–31 |
| index（3 次） | 4× | 303,558–304,035 | 1,779–1,792 | 16.8 | 83–117 | 1 / 87–117 | 55–56 | 596–693 | 10,001–10,009 | 31 |
| computed（3 次） | 4× | 304,028–307,559 | 1,463–1,663 | 33.3–33.4 | 50–167 | 0–15 / 0–1,079 | 50–51 | 579–709 | 9,993–10,009 | 31–32 |
<!-- bench:end -->

數字說明：

- 無條件時，index 的幀數是 1,788 到 1,800，computed 是 1,778 到 1,799，兩者的範圍重疊，看不出差別。
- 有條件、1× 時，index 是 1,799 到 1,800 幀，computed 是 1,791 到 1,795 幀，兩者的範圍沒有重疊。
- 有條件、4× 降速時，index 是 1,779 到 1,792 幀，computed 是 1,463 到 1,663 幀，每種各 3 次執行，兩者的範圍沒有重疊，差距比 1× 時大得多。
- 4× 時 p95 也有差：computed 是 33.3 到 33.4 ms，index 是 16.8 ms。所以比較時幀數與 p95 都要看。
- 1× 時 index 與 computed 都沒有 long task。4× 時 computed 有 0 到 15 次（0 到 1,079 ms），index 只有 1 次（87 到 117 ms）。computed 的 long task 較多，與它較少的幀數方向一致，但範圍很寬，每種只有 3 次執行。推測與 computed 每次寫入都整份重新過濾有關（沒有分開量）。
- 實際寫入都接近 10,000 行/秒（9,990 到 10,009），包括 4× 降速的 computed（9,993 到 10,009）。主執行緒沒有落後到影響資料進入 buffer，差別在繪製的平順度。

## 篩選在 Worker

`parse=worker`（預設）把篩選索引放在 Worker，`parse=main` 放在主執行緒，見 [ADR 0007](adr/0007-where-the-log-buffer-lives.md)。列之間只有 `parse` 不同，其他策略都是預設。每秒 10,000 行，預熱到 30 萬行，量 30 秒。worker 那列是預設的 `parse=worker`；main 那列是明確指定 `parse=main`。

```bash
npm run bench -- --rates 10000 --only 全部 --search-every 5
npm run bench -- --rates 10000 --only parse --search-every 5
npm run bench -- --rates 10000 --only 全部 --params 'show=error,warn&q=timeout' --cpu-throttle 4
npm run bench -- --rates 10000 --only parse --params 'show=error,warn&q=timeout' --cpu-throttle 4
```

換搜尋字（每 5 秒一次）：

<!-- bench:begin {"first":"解析（次數）","cols":["buffer","frames","p95","max","longTasks","heap","dom","write"],"rows":[{"label":"worker（預設）","match":{"fill":300000,"warmupMax":90,"duration":30,"searchEvery":5,"throttle":"1","rate":10000,"reactivity":"shallow","write":"batched","buffer":"capped","render":"virtual","filter":"index","parse":"worker","extras":{}}},{"label":"main","match":{"fill":300000,"warmupMax":90,"duration":30,"searchEvery":5,"throttle":"1","rate":10000,"reactivity":"shallow","write":"batched","buffer":"capped","render":"virtual","filter":"index","parse":"main","extras":{}}}]} -->
| 解析（次數） | 量測開始時緩衝 | 幀數 | 幀 p95（ms） | 最長幀（ms） | Long task（次數 / ms） | JS heap（MB） | DOM 節點 | 實際寫入（行/秒） |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| worker（預設）（3 次） | 301,049–301,556 | 1,789–1,798 | 16.7–16.8 | 33–67 | 0–2 / 0–124 | 60 | 596–701 | 9,993–9,999 |
| main（3 次） | 300,011–300,558 | 1,770–1,784 | 16.7–16.8 | 83–167 | 4–6 / 388–536 | 56 | 604–709 | 10,000–10,001 |
<!-- bench:end -->

條件固定（`show=error,warn&q=timeout`），CPU 降速 4 倍：

<!-- bench:begin {"first":"解析（次數）","cols":["buffer","frames","p95","max","longTasks","heap","dom","write"],"rows":[{"label":"worker（預設）","match":{"fill":300000,"warmupMax":90,"duration":30,"searchEvery":0,"throttle":"4","rate":10000,"reactivity":"shallow","write":"batched","buffer":"capped","render":"virtual","filter":"index","parse":"worker","extras":{"q":"timeout","show":"error,warn"}}},{"label":"main","match":{"fill":300000,"warmupMax":90,"duration":30,"searchEvery":0,"throttle":"4","rate":10000,"reactivity":"shallow","write":"batched","buffer":"capped","render":"virtual","filter":"index","parse":"main","extras":{"q":"timeout","show":"error,warn"}}}]} -->
| 解析（次數） | 量測開始時緩衝 | 幀數 | 幀 p95（ms） | 最長幀（ms） | Long task（次數 / ms） | JS heap（MB） | DOM 節點 | 實際寫入（行/秒） |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| worker（預設）（3 次） | 303,558–304,035 | 1,779–1,792 | 16.8 | 83–117 | 1 / 87–117 | 55–56 | 596–693 | 10,001–10,009 |
| main（3 次） | 303,510–305,036 | 1,762–1,800 | 16.8 | 17–250 | 0–2 / 0–451 | 50 | 547–701 | 9,995–10,004 |
<!-- bench:end -->

數字說明：

- 換搜尋字時，30 秒內整份重掃 6 次。main 每次量測有 4 到 6 次 long task（共 388 到 536 ms），worker 是 0 到 2 次（0 到 124 ms），兩者的範圍沒有重疊。
- 條件固定、4× 降速時，worker 有 1 次 long task（87 到 117 ms），main 是 0 到 2 次（0 到 451 ms），範圍重疊；幀數 worker 是 1,779 到 1,792，main 是 1,762 到 1,800，看不出明顯差別。
- JS heap：worker 的兩列是 55 到 60 MB，main 的兩列是 50 到 56 MB。worker 比較高，與 buffer 文字存兩份的預期一致。

## 早期量測的數字（已被取代）

commit 內文裡有兩組早期的數字，後來的量測沒有重現。commit 內文沒有改寫，所以 `git log` 還看得到它們：`9a0817c`（把 buffer 移出響應式）與 `4654a73`（每幀批次寫入）。這兩組不在本頁「數字怎麼寫」的範圍內，也不是現在的量測條件，所以本頁不再抄錄它們的數字。它們是從空的 buffer 開始量的，和現在的量測方式不同（見「量測方式」），數字不能直接比較。

## 還沒量的項目

下面的情境目前沒有數字。列在這裡，免得讀者以為已經量過。

- 瀏覽器裡 10 分鐘以上的 JS heap 變化。還不知道截斷後 heap 會不會維持平穩。Node 裡 600 萬行的 heap 是平的（見 ADR 0001），但那不是瀏覽器的數字。
- 背景分頁（`requestAnimationFrame` 不會觸發）時的寫入行為。批次寫入的理由之一就是這個情境。
- 突發流量，也就是短時間內大量湧入的情況。
- CPU 降速下的響應式與寫入比較。降速量了基準、篩選與解析（worker 與 main），響應式與寫入還沒有。
- `write=each` 搭配 `reactivity=deep` 且 `render=virtual` 的組合。
- 跟隨捲動的頻率上限（250 ms）。bench 沒有切換它的參數，比較時要改常數。保留它是為了畫面穩定，這是視覺上的判斷。
- 虛擬列表下，幀 p95 已經接近一幀的時間（16.7 ms），看不出主執行緒多做了多少工作。所以「量不到差別」不等於「沒有差別」。要看出這一點，需要其他指標。

## 量測方法的說明

- headless Chromium 繪製時沒有真正的螢幕。幀時間和同一台機器上有視窗的結果接近但不完全相同；`--headed` 會開視窗執行。
- worker 訊息塞滿事件迴圈時，Chromium 仍會繪製，但計時器可能被延後好幾秒。所以面板與推送給測試程式的快照都用 `requestAnimationFrame` 驅動，而不是 `setInterval`。

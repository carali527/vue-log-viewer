# vue-log-viewer

用 Vue 3 顯示大量即時 log：每秒 1 萬行、buffer 約 30 萬行，畫面仍接近 60 fps。每一項效能決定都保留了直覺寫法，可以從網址或頂端的策略列切換，在同一頁比較差距。

線上版：<https://vue-log-viewer-cl3urfjnqq-de.a.run.app>

![每秒 1 萬行：搜尋 timeout、跳到錯誤、往上捲動暫停、回到最新](docs/demo.gif)

下表是每秒 1 萬行、沒有 CPU 降速的結果。量測環境是 Apple M1 與 headless Chromium 159，量測段在 buffer 達到約 6 萬行之後開始，觀察 30 秒。每一列是 3 次執行，表中每個數字是所有執行的最小到最大值。表格由 `npm run bench:write` 從 `bench/snapshot.json` 產生，完整的條件與其他表格見 [docs/benchmarks.md](docs/benchmarks.md)。

<!-- bench:begin {"first":"設定（次數）","cols":["buffer","frames","p95","longTasks","write","dom"],"rows":[{"label":"全部直覺寫法","match":{"fill":60000,"warmupMax":90,"duration":30,"searchEvery":0,"throttle":"1","rate":10000,"reactivity":"deep","write":"each","buffer":"unbounded","render":"all","filter":"computed","parse":"worker","extras":{}}},{"label":"全部優化寫法（預設）","match":{"fill":60000,"warmupMax":90,"duration":30,"searchEvery":0,"throttle":"1","rate":10000,"reactivity":"shallow","write":"batched","buffer":"capped","render":"virtual","filter":"index","parse":"worker","extras":{}}}]} -->
| 設定（次數） | 量測開始時緩衝 | 幀數 | 幀 p95（ms） | Long task（次數 / ms） | 實際寫入（行/秒） | DOM 節點 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 全部直覺寫法（3 次） | 60,050–60,058 | 16–17 | 2,666.5–4,133.2 | 0 / 0 | 262–284 | 406,802–412,831 |
| 全部優化寫法（預設）（3 次） | 67,549–68,060 | 1,798–1,800 | 16.7–16.8 | 0–1 / 0–52 | 9,997–10,008 | 574–576 |
<!-- bench:end -->

「全部直覺寫法」是五項策略都切回直覺寫法：`reactivity=deep&write=each&buffer=unbounded&render=all&filter=computed`。`parse` 在 `filter=computed` 時不作用，所以沒有列入。

直覺寫法的幀數很少，寫入速率也遠低於來源，而且在執行之間變動很大。long task 不計樣式、排版與繪製的時間，所以幀可以很慢而 long task 很少。推測主要成本是把大量 DOM 節點畫出來（沒有分開量）。其餘的行還在 worker 的訊息佇列裡排隊。完整的範圍見 [docs/benchmarks.md](docs/benchmarks.md)。

## 操作導覽

1. **開始。** 按「開始」，把速率設為 1 萬行/秒。效能面板的幀時間 p95 會接近 16.7 ms，也就是 60 Hz 螢幕的一幀。
2. **篩選。** 工具列可以依等級（網址參數 `show`）與關鍵字（`q`）篩選。條件寫在網址上，重新整理或分享連結都會保留。篩選開著的時候，新進的行也會即時套用。關鍵字不分大小寫，照字面比對，不是正規表示式，符合的文字會標出來。搜尋框輸入後 200 ms 才套用。
3. **永久連結。** 點任一行的行號，網址會換成 `#L…`，連結同時複製到剪貼簿。範圍可以寫成 `#L1234-L1250`。在新分頁打開，會等那一行出現、捲到中間並高亮。網址只記行號；超出 buffer 上限的行會顯示「已被截斷」與目前最早的行號。
4. **跳到錯誤。** `e` 跳到下一個錯誤，`E` 往回跳；工具列顯示「第 N / M 個錯誤」。有篩選條件時，只在篩選後看得到的錯誤之間跳。
5. **快捷鍵。** 按 `?` 看全部快捷鍵，下表是同一份內容。
6. **往上捲動。** 工具列顯示「已暫停自動捲動」，「回到最新」按鈕會顯示新進的行數。按下後恢復跟隨。
7. **看差距。** 在網址後面加上 `?reactivity=deep&guard=off`，buffer 變大後，幀時間明顯變慢。`guard=off` 會關掉安全機制，畫面上方會顯示提示。
8. **逐項切回直覺寫法。** 再加上 `&render=all`、`&write=each` 等參數，可以看到渲染與寫入各自的代價。`render=all` 時 DOM 節點數隨行數增加。
9. **區段。** 串流裡 `::section 名稱` 到 `::endsection` 之間的行會分成一個區段，標記行本身不顯示。網址加上 `?sections=N`（或在頂端的「區段」欄位填入每區段的行數）就會產生區段；預設 0，不分區段。工具列的「展開所有區段」與「收合所有已結束的區段」可以一次切換全部。

## 策略開關

頂端的策略列可以把每一項策略單獨切回直覺寫法。切換會重新載入頁面，讓每種寫法都從乾淨的狀態開始量。切換前正在執行的串流，重新載入後會自動重新開始，畫面會清空；暫停或停止中的串流，重新載入後不會自動開始。

| 策略         | 直覺寫法                       | 優化寫法（預設）                                     | 網址參數            |
| ------------ | ------------------------------ | ---------------------------------------------------- | ------------------- |
| `reactivity` | `deep`：整個陣列是深層響應式   | `shallow`：一般陣列原地修改，只追蹤版本號            | `?reactivity=deep`  |
| `write`      | `each`：每一行到達就寫入       | `batched`：每幀寫入一次，另有計時器與行數上限        | `?write=each`       |
| `buffer`     | `unbounded`：不設上限          | `capped`：保留最近約 30 萬行                         | `?buffer=unbounded` |
| `render`     | `all`：每一行都放進 DOM        | `virtual`：只渲染看得到的列                          | `?render=all`       |
| `filter`     | `computed`：每次重算整個陣列   | `index`：只掃描新進的行，記錄符合的位置              | `?filter=computed`  |
| `parse`      | `main`：篩選索引在主執行緒     | `worker`：篩選索引在 Web Worker，主執行緒只存位置    | `?parse=main`       |

- 只要有任何一項是直覺寫法，累積到 5 萬行時就會停止資料來源，並在畫面上方顯示原因，這是為了避免分頁卡死。`?guard=off` 會關掉這個保護機制，主要用在基準測試。
- `parse` 這個名稱保留原來的規格寫法，實際控制的是篩選索引放在哪一個執行緒；ANSI 解析一律在主執行緒（見 [ADR 0007](docs/adr/0007-where-the-log-buffer-lives.md)）。`parse=main` 在策略表裡也是直覺寫法，所以切到它也會啟動同一個保護機制。

## 快捷鍵

| 按鍵             | 動作                                           |
| ---------------- | ---------------------------------------------- |
| `/`              | 聚焦搜尋框                                     |
| `n`、`Shift+N`   | 下一個、上一個搜尋結果                         |
| `e`、`Shift+E`   | 下一個、上一個錯誤                             |
| `Shift+G`、`End` | 跳到最新並恢復自動捲動                         |
| `?`              | 顯示快捷鍵說明                                 |
| `Esc`            | 在搜尋框裡清除並離開；在說明對話框裡關閉       |

焦點在輸入框裡時，只有 `Esc` 有效。輸入法組字中，或按著 Ctrl、Cmd、Alt 時，快捷鍵都不觸發。

## 幾個問題與取捨

每一節依序寫遇到的問題、怎麼量、怎麼解、解完的結果和代價。這裡不放數字：範圍、條件與限制都在 [docs/benchmarks.md](docs/benchmarks.md)。

### 1. 響應式：buffer 不放進 Vue 的響應式系統

**遇到的問題。** `ref<LogLine[]>` 會把每一行包成 Proxy，每次 `push` 都要經過依賴追蹤。

**怎麼量。** 只切換 `reactivity`，其他策略都用優化寫法。虛擬列表下，1 萬行/秒、從 6 萬行以上開始量 30 秒。

**怎麼解。** `LogBuffer` 是純 TypeScript，原地修改。Vue 只追蹤一個 `shallowRef` 的版本號。

**解完的結果。** 同樣是虛擬列表、1 萬行/秒，shallow 的幀數接近理想值，p95 約一幀，long task 幾乎沒有；deep 的幀數只有 shallow 的一小部分，寫入速率也略低。數字見 [docs/benchmarks.md](docs/benchmarks.md) 的「把 buffer 移出 Vue 的響應式」。

**代價。** 寫入的地方要記得更新版本號，元件透過版本號得知資料有變。在 `render=all` 的對照裡（其他策略是直覺寫法），shallow 的幀數也比 deep 多，但兩者都遠低於理想值，渲染每一行的成本仍是主要瓶頸。deep 慢的原因是 Proxy 與依賴追蹤，還是垃圾回收，目前還分不開。

### 2. 渲染：只畫看得到的列

**遇到的問題。** `v-for` 會把全部的行放進 DOM，節點數跟著行數一起變大。

**怎麼量。** 只切換 `render`，寫入使用預設的批次寫入。1 萬行/秒、30 秒內，`all` 的 DOM 節點數會增加到幾十萬，幀數很少。

**怎麼解。** `@tanstack/vue-virtual` 只渲染看得到的列，上下各多渲染 20 列（overscan）。其他行只用一個元素撐出捲軸的高度。

**解完的結果。** `virtual` 在 1 萬行/秒時幀數接近理想值，p95 約一幀，DOM 節點只有幾百個，不隨行數增加。1,000 行/秒時，`all` 的幀數只有個位數。

**代價。** 列高是量出來的（見第 7 節），過長的行用省略號或展開按鈕處理。瀏覽器的頁內搜尋找不到沒有渲染的行，要用上方的搜尋框。每次行數改變，virtualizer 都會重算每一列的位置；在 Node 裡量過 30 萬行時的重算成本（`npm run bench:micro -- --only virtualizer`，數字見 [ADR 0002](docs/adr/0002-virtualization.md)）。

### 3. 寫入：每行寫一次，還是每幀寫一批

**遇到的問題。** 每一行到達就寫入一次，並觸發一次更新。更新的次數跟著來源的速度走。

**怎麼量。** 只切換 `write`，`render=all` 與 `render=virtual` 各量一次。

**怎麼解。** `Batcher` 把收到的行先排隊，在下一個動畫幀寫入。背景分頁沒有動畫幀，所以另外有 250 ms 的計時器。排隊達到 1 萬行時立刻寫入。三個條件先到先寫。

**解完的結果。** 在 `render=all` 下，1 萬行/秒時，批次寫入的寫入速率較高，但幀數與 p95 反而比每行寫入差，因為要畫的行變多了。在 `render=virtual` 下，兩者的幀數與寫入速率都接近理想值，看不出差別。

**代價與結論。** 寫入的行多了，要畫的列也多，所以在 `render=all` 下幀反而更差。在虛擬列表下量不到效果，這不代表沒有差別：幀 p95 已經接近一幀的時間，看不出主執行緒多做了多少工作。背景分頁與突發流量的情境還沒有量測。目前保留批次寫入作為預設，理由是這些情境，但它們還沒有數字支持。

### 4. buffer：行數有上限

**遇到的問題。** 行只增不減，記憶體跟著增加。

**怎麼量。** 基準測試裡沒有單獨比較 buffer 的一列。這一項的數字來自 Node 量測（`npm run bench:micro -- --only buffer`，見 [ADR 0001](docs/adr/0001-log-buffer-cap.md)）：寫入數百萬行，每批 500 行。截斷的那一批成本很小，強制 GC 後 heap 沒有隨行數增加。

**怎麼解。** 保留約 30 萬行。超過 33 萬行時，一次截回 30 萬行。這樣每 3 萬行才搬動一次陣列，不是每一批都搬。

**代價。** 行數會在 30 萬到 33 萬之間浮動。截斷之後，所有依位置記錄的索引（篩選與捲動位置）都要跟著位移。

### 5. 篩選：增量索引

**遇到的問題。** `computed` 每次寫入都會重新過濾整個 buffer。30 萬行時，每一幀都為了幾百行新資料付出 30 萬行的成本。

**怎麼量。** 只切換 `filter`，條件是只顯示 ERROR 與 WARN，並搜尋 `timeout`。Node 量測（`npm run bench:micro -- --only filter`）比較整份過濾與增量同步的成本，差距很大，數字不寫進文件。瀏覽器裡（1 萬行/秒、30 萬行、CPU 降速 4 倍）：`computed` 的幀數明顯比 `index` 少，兩者的範圍沒有重疊（見 [docs/benchmarks.md](docs/benchmarks.md) 的「穩態」）。

**怎麼解。** `FilteredIndex` 記錄符合條件的行的位置。新進的行只檢查一次，截斷時丟掉前面的一段，換條件時才整份重掃。

**代價。** 換條件仍要整份重掃，關鍵字最慢。搜尋框有 200 ms 的延遲，打字時不會每個字都重掃。增量同步在三種條件下都很便宜（數字見 [ADR 0003](docs/adr/0003-filter-index.md)）。

### 6. 篩選搬進 Worker（`parse=worker`，預設）

**遇到的問題。** 增量索引解決了每次寫入的成本，但換條件時仍要整份重掃。30 萬行時，這次重掃在主執行緒上會佔用可觀的時間，打字搜尋時畫面會頓一下。

**怎麼量。** 只切換 `parse`，1 萬行/秒、30 萬行、量 30 秒。量測段內每 5 秒換一次搜尋字（`timeout`、`error`、`warn`、清除，循環），30 秒內重掃 6 次。兩種解析都量過多次。

換搜尋字時，`parse=main` 每次量測都有好幾次 long task，`parse=worker` 少很多，兩者的範圍沒有重疊（數字見 [docs/benchmarks.md](docs/benchmarks.md) 的「篩選在 Worker」）。

條件固定不變時（只顯示 ERROR 與 WARN、搜尋 `timeout`，CPU 降速 4 倍），兩者的幀數範圍重疊，看不出差別。新進的行只做增量同步，在主執行緒上本來就很便宜。

**怎麼解。** buffer 留在主執行緒，`FilteredIndex` 搬進 Worker。新進的行複製一份送過去，Worker 回傳符合條件的行的位置，主執行緒用位置從 buffer 取行。渲染路徑不變，仍是同步的。每次換條件開一個新世代，晚到的舊結果直接丟掉。細節見 [ADR 0007](docs/adr/0007-where-the-log-buffer-lives.md)。

**代價。** 每一行的文字存兩份，主執行緒與 Worker 各一份。錯誤導覽（`e` / `E`）的索引也放在同一個 Worker 裡，共用這份副本。換條件後，結果要等 Worker 算完才會出現；這段時間畫面保留舊的結果。

### 7. 長行與列高：量測每一列

**遇到的問題。** 超過 500 字元的行要能展開，展開後列高就不是固定的 20 px 了。虛擬列表的位置計算因此不能再用「第幾列乘以 20」。

**怎麼量。** 1 萬行/秒、30 萬行、30 秒，預設的量測列高與 `rows=fixed`（固定列高）都量過。

**怎麼解。** 每列掛載時用 `measureElement` 量一次；展開或收合後在下一個畫面更新時再量一次。超過 500 字元預設截斷，按鈕顯示「展開（共 N 字元）」，字數不含色碼。

**解完的結果。** 量測與固定的幀時間幾乎一樣。在「跟著最新一行捲動」的情境下，量測的成本看不出來。ANSI 解析在 Node 裡量過單行成本，快取命中時更低（數字見 [ADR 0006](docs/adr/0006-measuring-row-heights.md)）。

**代價。** 每一列第一次出現時都要讀一次高度，會強制版面計算；展開後後面列的位置要重算。展開造成的重排，以及大量列同時展開的情境沒有量過。完整的表格與判斷見 [ADR 0006](docs/adr/0006-measuring-row-heights.md)。

### 8. 自動捲動：只在使用者輸入之後暫停

**遇到的問題。** 虛擬列表會自己微調捲動位置，兩次捲動之間也會長出新的列。只看捲動事件的話，沒有人操作也會被判成往上捲，然後自己暫停。

**怎麼做。** 暫停要同時符合三個條件：500 ms 內有使用者輸入（滾輪往上、觸控、按住捲軸、方向上鍵、PageUp、Home）；這次捲動讓位置往上移；捲動後不在底部。捲到底部就恢復跟隨。程式捲動（例如打開行號連結）暫停後，捲到底部也不會恢復，要等使用者再操作一次。按「回到最新」時也會清除輸入的時間窗。暫停中發生截斷時，畫面會依記住的列編號找回原來的位置。

**怎麼驗證。** 元件測試用假的時間，把三種錯誤寫法換進來，對應的測試都會失敗。e2e 只驗證整個流程，因為誤判的時序在真實瀏覽器裡很難穩定重現。

**代價。** 輸入的清單要和實際的操作對應。新增會往上捲的操作（例如新的快捷鍵）時，要同步更新。完整的判斷與取捨見 [ADR 0004](docs/adr/0004-auto-follow.md)。

### 9. 網路：斷線續傳與閒置偵測

**遇到的問題。** SSE 來源斷線時，瀏覽器內建的 `EventSource` 重連沒有退避，收到結束訊號後還會自己重連，也分不出「沒有資料」與「斷線」。中間的 proxy 可能不會把斷線傳給瀏覽器。

**怎麼量。** 整合測試：真的啟動伺服器，每 15 到 25 秒隨機切斷連線，跑 60 秒，檢查行序號連續、不重複、不遺漏（`npm run test:integration`）。通過。

**怎麼解。** 自己管理重連：退避 1、2、4、8 秒，上限 10 秒，連上後歸零。續傳以最後收到的序號為準（`lastEventId`），重複的行丟掉。收到 `end` 後不再重連。20 秒沒有任何資料就視為斷線。分頁隱藏超過 30 秒就釋放連線，回到前景時續傳。

**解完的數字。** 上面的 60 秒整合測試。這是正確性的測試，不是效能數字。

**代價。** 伺服器重啟後，client 的序號可能比新伺服器已產生的還大，之後不會有新行，直到追上為止；banner 仍顯示已連線，按「清除」可以恢復（見 [ADR 0008](docs/adr/0008-sse-resume-and-reconnection.md)）。續傳的位置超出伺服器保留的範圍（預設最近 50 萬行）時，中間的行會無聲地遺失。

## 其他功能

- **ANSI 色碼。** SGR 色碼（前景、背景、亮色、粗體、重設）渲染成顏色。其他控制碼去除。看起來像 HTML 的文字以文字顯示，不會產生元素。
- **長行。** 超過 500 字元的行預設截斷，按「展開（共 N 字元）」看全文。`?rows=fixed` 不能展開，只用於比較。
- **篩選與搜尋。** 依等級（`show`）與關鍵字（`q`）篩選，條件寫在網址上，重新整理或分享連結都會保留。
- **截斷提示。** 超過保留的上限時，畫面上會顯示已截斷的行數。
- **效能面板。** 每秒寫入行數、幀時間（p50 與 p95）、long task、JS heap、DOM 節點數。long task 與 JS heap 只有 Chromium 支援，其他瀏覽器會顯示「不支援」。
- **來源控制。** 速率可以從每秒 100 行調到 5 萬行。來源可以開始與暫停，「清除」會清掉已經累積的行。
- **SSE 來源。** `?source=sse` 改由本機伺服器（`npm run server`）提供資料。頂端的產生器控制會隱藏，速率由伺服器決定；連線狀態顯示在 banner。
- **永久連結。** 見操作導覽第 3 點。
- **上一個／下一個錯誤。** 工具列的按鈕與 `e`／`E`。有篩選條件時，只在篩選後看得到的錯誤之間跳。
- **區段。** 標題列顯示名稱、行數、耗時；含錯誤的區段標示「含錯誤」，進行中的區段標示「進行中」。含錯誤的已結束區段預設展開，其他已結束的區段預設收合，收合的區段在列表裡只佔一列；進行中的區段永遠展開。篩選或搜尋時，符合的區段自動展開並標示「符合 N 行」，使用者手動收合的仍然收合。跳到錯誤或打開永久連結時，目標所在的區段會展開。區段只支援一層，不巢狀。

## 架構

```
src/
├── core/         不依賴 Vue 的邏輯：log 產生器、buffer、批次寫入、篩選索引、區段與可見列索引、ANSI 解析、捲動判斷
├── filter/       篩選的 Worker 版本：FilterCore（不碰 Worker API）與 WorkerFilter（主執行緒這一端）
├── sources/      log 來源：產生器 Worker、SSE 來源與重連
├── metrics/      幀時間、long task、heap 等量測
├── composables/  把 core 接到 Vue
├── stores/       篩選條件（Pinia）
└── components/   畫面
server/           SSE 伺服器（node:http），本機執行
bench/            基準測試（Playwright）與 Node 微量測
scripts/          Node 的載入器（`@/` 別名與不含副檔名的 import）
e2e/              Playwright 端到端測試
```

`src/core/` 不能 import Vue 或 Pinia，ESLint 規則 `app/core-is-framework-free` 會擋下。效能相關的邏輯因此可以直接在 Node 裡測試與量測（`npm run bench:micro`），不需要掛載元件；Vue 只負責在資料變動時通知畫面。

產生器與篩選各用一個 Worker，兩者不共用記憶體。篩選的 Worker 持有 buffer 的副本（見 [ADR 0007](docs/adr/0007-where-the-log-buffer-lives.md)）。

## 在本機執行

需要 Node 22 以上。

```bash
npm install
npm run dev
```

測試與檢查：

```bash
npm run test
npm run lint
npm run type-check
```

`npm run lint` 只檢查，不會改檔案。要自動修正，用 `npm run lint-fix`。

e2e 測試與基準測試都用 Playwright 開 Chromium。第一次執行前先安裝：

```bash
npx playwright install chromium
npm run test:e2e
```

本機 SSE 伺服器，開啟 `?source=sse` 後從伺服器接資料（`sseUrl` 參數可以改位址）：

```bash
npm run server
npm run server -- --rate 200 --total 5000 --chaos off --port 4300
npm run server -- --sections 1000
npm run test:integration
```

基準測試（參數見 [docs/benchmarks.md](docs/benchmarks.md)）與 Node 的微量測：

```bash
npm run bench
npm run bench -- --rates 10000 --search-every 5
npm run bench:summary
npm run bench:publish
npm run bench:write
npm run bench:micro
```

`npm run bench` 用 `node bench/run.ts` 直接執行 TypeScript，依賴 Node 內建的型別剝除功能。本機是用 Node 22.23 測的，較舊的 22.x 上可能會失敗。macOS 上 `npm run bench` 會自己用 `caffeinate` 防止閒置睡眠。

## 已知限制

- JS heap 與 long task 只有 Chromium 量得到，其他瀏覽器的面板會顯示「不支援」。
- 列高是量出來的；大量列同時展開的情境沒有量過。`?rows=fixed` 只用於比較，不能展開。
- 沒有渲染的行無法用瀏覽器的頁內搜尋找到，請用上方的搜尋框。
- 換條件時要重新掃描整個 buffer。在 `parse=worker` 下，掃描在 Worker 裡做，主執行緒只承擔結果轉成陣列的成本。
- 區段只支援一層，標記必須從行首開始（`::section` 後面要是空白或行尾）。標題列的行數與耗時包含被截斷的部分。
- 有區段時，新行接在最後的那一批只更新最後一段（需要 `filter=index`）；其他變動（篩選、收合、截斷、清除）與 `filter=computed` 仍整份重建，成本隨區段數增加（見 ADR 0009）。
- `parse=worker` 時 buffer 的文字存兩份，heap 會增加；bench 裡 worker 的 JS heap 比 main 高（數字見 [docs/benchmarks.md](docs/benchmarks.md)）。
- ANSI 解析還在主執行緒（見 ADR 0007）。
- SSE：伺服器重啟後需要按「清除」。續傳超出保留範圍的行會遺失，畫面不會顯示錯誤（見 ADR 0008）。
- e2e 的 follow 測試在預設（worker）路徑下偶爾失敗一次，重跑會通過。原因還沒查清，疑似程式捲動與使用者捲動的時序競態。
- 永久連結指向的行被截斷後，只會顯示提示，不會跳到其他行。
- 基準測試只在 Apple M1 上量過。表格由 `npm run bench:write` 從 `bench/snapshot.json` 產生；重跑的 18 組命令見 `docs/benchmarks.md` 的「重跑全部表格」。
- 標示為 Node 的數字（`bench:micro`）量的是 JavaScript 本身的成本，不含繪製。

## 文件

- [docs/benchmarks.md](docs/benchmarks.md)：量測方式、結果、已被取代的早期數字，以及還沒量的項目。
- [docs/adr/](docs/adr/)：設計上的取捨。
  - [0001：log buffer 上限約 30 萬行](docs/adr/0001-log-buffer-cap.md)
  - [0002：用 @tanstack/vue-virtual 虛擬化列表](docs/adr/0002-virtualization.md)
  - [0003：用增量索引做篩選](docs/adr/0003-filter-index.md)
  - [0004：自動捲動只在使用者輸入之後暫停](docs/adr/0004-auto-follow.md)
  - [0005：行號永久連結](docs/adr/0005-line-permalinks.md)
  - [0006：列高可變時量測每一列；ANSI 解析結果用小快取](docs/adr/0006-measuring-row-heights.md)
  - [0007：log buffer 留在主執行緒，篩選索引放進 Worker](docs/adr/0007-where-the-log-buffer-lives.md)
  - [0008：SSE 續傳與重連](docs/adr/0008-sse-resume-and-reconnection.md)
  - [0009：區段與可見列索引](docs/adr/0009-sections-and-the-visible-row-index.md)

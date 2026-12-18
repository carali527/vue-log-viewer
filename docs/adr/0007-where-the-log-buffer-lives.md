# 0007：log buffer 留在主執行緒，篩選索引放進 Worker

## 狀態

已採用

## 背景

要把篩選搬到 Web Worker，讓主執行緒只負責顯示。篩選要比對每一行的文字，而行存在主執行緒的 buffer 裡。搬之前要先決定兩件事：行的資料放在哪裡，以及 worker 怎麼拿到它。

[0003](0003-filter-index.md) 已經把篩選做成增量索引：新進的行只掃一次，截斷時丟掉前面一段，換條件時才整份重掃。搬到 worker 不改演算法，改的是索引在哪個執行緒、行要不要複製過去。

列出三種做法，並建議先做原型比較前兩種。

## 選項

1. **buffer 放在 worker。** 主執行緒只向 worker 要畫面上那一段。主執行緒最輕，但每次捲動都要非同步取資料；一幀內拿不到的列只能空白或保留舊內容，畫面可能閃空白。**沒有做原型。** 這個判斷來自渲染路徑的推論，沒有實際量過。
2. **buffer 留在主執行緒，篩選索引放在 worker。** 新進的行複製一份送給 worker，worker 維護符合行的位置後回傳，主執行緒用位置從 buffer 取行。渲染路徑不變、同步；代價是文字存兩份。
3. **用 `SharedArrayBuffer` 共用。** 不需要複製，理論上最快。但它需要 cross-origin isolation（COOP／COEP 回應標頭），GitHub Pages 不能設定回應標頭，部署後無法啟用。用 service worker 模擬標頭的做法沒有試。

## 決定

採用選項 2。

- **渲染保持同步。** virtualizer 取列的路徑不經過 worker，畫面不會因為等待結果而空白，這是選項 1 的主要風險。
- **改動範圍小。** buffer、virtualizer、ANSI 解析都不動，只有 `filter=index` 的索引換了位置（`createFilterHub`，見 `src/composables/useVisibleLines.ts`）。
- **能部署到 GitHub Pages。** 不需要額外的回應標頭。
- **worker 只存副本。** `FilterCore`（`src/filter/filterCore.ts`）保留的範圍與主執行緒 buffer 相同：主執行緒截斷時，worker 跟著截掉前面。演算法用的是同一個 `FilteredIndex`，所以截斷與增量的行為和主執行緒完全一致。

### 訊息與世代

- 主執行緒送出三種訊息：`lines`（新進的行與截斷數）、`criteria`（條件）、`reset`（清空）。行以一般物件複製過去，因為響應式的 Proxy 不能用 `postMessage` 傳送。
- 每次換條件或清空都開新的世代（gen）。worker 回傳的結果帶著世代，主執行緒只接受目前世代的結果，晚到的舊結果直接丟掉（`WorkerFilter`，`src/filter/workerFilter.ts`）。`WorkerFilter` 沒有預設視圖：所有視圖都用 `open()` 開啟，篩選結果與錯誤導覽各一個。
- `epoch`：已有的位置被整份改寫（重新篩選或清空）時加一；新行接在後面不加。worker 用 `FilterChannel.epoch`，主執行緒用 `FilteredIndex.epoch`。區段列表用它判斷能不能只更新最後一段（見 ADR 0009）。
- 換條件時保留舊結果，直到新結果回來；清空時立即丟掉，否則會把已經不存在的行留在畫面上。

### ANSI 解析留在主執行緒

ANSI 解析沒有搬到 worker，理由如下：

- 解析只針對畫面上看得到的列（加上 overscan），不是整個 buffer；`ParsedLineCache`（2,000 行）還會重複使用結果。
- [0006](0006-measuring-row-heights.md) 在 Node 裡量到每行解析只要微秒量級。畫面上幾十列加起來遠低於一幀的 16.7 ms。
- 搬到 worker 的話，解析結果（片段與樣式）要送回主執行緒。送回的複製成本可能抵銷省下的部分，但這一點沒有量過。

所以策略名稱 `parse` 沿用，實際上只控制篩選索引放在哪個執行緒。

### 策略的標記

`parse` 在 `src/strategies.ts` 裡把 `main` 標為直覺寫法，並設為 `guarded: true`。這是判斷，不是量測的結果：

- 主執行緒的索引演算法和 worker 相同，只是位置不同，所以 `main` 並不是「會讓分頁卡死的寫法」。
- 保留這個標記，是為了讓 `parse=main` 進入策略表，並讓 bench 為它產生一組比較設定。
- 副作用：只要切到 `parse=main`，安全機制就會生效，串流會在 5 萬行停止（除非 `guard=off`）。若不希望如此，把 `guarded` 改成 `false` 即可。

## 量測

（見 [docs/benchmarks.md](../benchmarks.md) 的「篩選在 Worker」一節。）

## 驗證

- `src/filter/__tests__/workerFilter.spec.ts`：世代（換條件時舊結果晚到、清空後舊的增量）、可見起點、響應式的條件與行可以送進 worker。worker 替身用 `structuredClone` 複製訊息，所以不能複製的資料會在測試裡失敗。
- `src/filter/__tests__/filterCore.spec.ts`：worker 的核心邏輯。
- `src/composables/__tests__/useVisibleLines.worker.spec.ts`：隨機操作的測試。
- `src/__tests__/App.navigation.spec.ts`：worker 路徑下，行號連結會等結果到達、捲到該行並高亮。
- e2e 的 filter 與 permalink 測試以預設（worker）路徑執行。

e2e 抓到一個單元測試漏掉的錯誤：響應式的條件物件送進 `postMessage` 時丟出 `DataCloneError`。原本的替代品（沒有 Worker 的環境）不複製訊息，所以 jsdom 測試一直通過。現在替代品與測試替身都會先 `structuredClone`，同樣的錯誤在單元測試裡就會出現。

## 影響

- **文字存兩份。** worker 的副本與主執行緒 buffer 的範圍相同，所以 heap 大約增加一份文字；數字見 benchmarks。
- **錯誤導覽也在 Worker 裡。** 上一個／下一個錯誤是第二個視圖（`FilterChannel`），和篩選結果共用同一個 worker 與同一份副本，不會再多存一份文字。換搜尋字時，錯誤導覽的結果與篩選結果一起在 Worker 裡重算，不會在主執行緒重掃。`parse=main` 或 `filter=computed` 時，錯誤導覽仍用主執行緒的索引。
- **篩選結果晚一步到達。** 換條件時畫面保留舊結果，直到新結果回來。行號連結要等結果，見 `useLineLink` 與 `visible.revision`。
- **結果很多時，主執行緒仍有一次成本。** 整份結果回來時，`WorkerFilter` 會把 `Float64Array` 轉成一般陣列（`Array.from`）。符合的行很多（幾十萬列）時，這一步佔用主執行緒；沒有量過上限。
- **`parse=main` 會觸發安全機制**，見上面的「策略的標記」。

# 0002：用 @tanstack/vue-virtual 虛擬化列表

## 狀態

已採用

## 背景

全部渲染時，每一行都佔 DOM 節點，節點數隨行數成正比，每次更新都要處理全部（數字見 [benchmarks.md](../benchmarks.md) 的「虛擬列表」一節）。批次寫入讓頁面能吃下更多行，但每一幀反而更慢，因為 DOM 跟著行數一起長大。

畫面上一次只放得下約 40 列，其他行只需要撐出高度，讓捲軸位置正確。

## 選項

1. **全部渲染。** 保留為 `render=all`，用來比較。
2. **自己寫虛擬列表。** 列高固定時核心很小：`start = floor(scrollTop / rowHeight)`，從那裡開始渲染，再用一個高度為 `count × rowHeight` 的元素撐出捲動範圍。
3. **用 `@tanstack/vue-virtual`。** 它是 headless 的：只負責算出哪些列看得到、該放在哪裡，DOM 和樣式由自己決定。

## 決定

採用選項 3。

固定列高的核心自己寫不難，難的是周邊：上方的列變動時維持捲動位置、捲到指定的行（行號連結與跳到錯誤會用到）、overscan、尺寸變化。這些套件都已經做好也測過。因為是 headless，不會限制 markup，baseline 的列版面可以原封不動沿用。時間就花在套件不處理的部分：批次寫入、buffer、篩選索引、自動跟隨最新的行。

用法：

- `estimateSize` 回傳 20 px，當作尚未量測的列的估計值。預設的 `rows=measure` 每一列渲染後都用 `measureElement` 量實際高度，超長行才能展開；做法與成本見 [0006](0006-measuring-row-heights.md)。`rows=fixed` 不量測、列高固定 20 px，超長行只靠省略號，留著當作比較的基準。
- `getItemKey` 回傳該行的 `seq`，buffer 從前面丟掉舊行時，每一列的 key 不會變。
- `getItemKey`、`estimateSize`、`getScrollElement` 在 `setup` 裡定義一次。選項物件是 `computed`，在裡面建立的函式每次重算都是新的。
- `count` 會讀 store 的 `version`，因為 buffer 是原地修改的一般陣列。
- 每一列用 inline 的 `transform: translateY(...)` 定位。如果每個位置產生一個 class，看過的每個位移都會多一條 CSS 規則。
- `overscan: 20` 在上下各多渲染 20 列，快速捲動時下一幀之前不會露出空白。

## virtualizer 本身的成本

`count` 每次改變，virtualizer 會重算**每一列**的位置，包括看不到的列：它走過全部 `count` 個項目，逐一呼叫 `getItemKey` 和 `estimateSize`，填進一個 `Float64Array`。在 Node 裡（Apple M1，`npm run bench:micro -- --only virtualizer`）量從改變 `count` 到取得可視列的時間。選項與 LogView 相同，行數在 `total` 與 `total + 1` 之間交替，每次都要重算：

這個成本隨行數增加。Node 微量測的數字不寫進文件，要看請跑上面的指令。以上是固定列高的情況。列高可變時的成本見 0006。

`count` 沒變時直接回傳快取。批次寫入讓 `count` 每幀最多變一次，所以 virtualizer 的重算不會每一批都發生。瀏覽器的穩態（10,000 行/秒、30 萬行，見 [benchmarks.md](../benchmarks.md) 的「篩選」一節）幀數是 1,788 到 1,800（各 3 次執行），目前可以接受。如果之後不能接受，做法是針對固定列高自己算可視範圍（O(1)），捲到指定行仍然交給套件。

## 影響

- 不論保留多少行，DOM 都維持在幾百個節點。
- 列高可變。列的頂端位置要問 virtualizer（`getOffsetForIndex`），不能再用 `index × 20` 算；跟隨最新行與截斷補償都改成這樣算。
- 每一列第一次出現時都要讀一次 `offsetHeight`，會強制版面計算。這個成本與固定列高相比多少，量在 0006。
- 沒渲染的文字無法用瀏覽器的頁內搜尋找到，搜尋要透過 app 自己的篩選。

# 0004：自動捲動只在使用者輸入之後暫停

## 狀態

已採用

## 背景

畫面預設跟著最新一行。使用者往上捲閱讀時要暫停，否則畫面會把人拉走；沒有人操作時，畫面不能自己停下來。

判斷「使用者往上捲」有兩個難點：

- 程式自己也會改變捲動位置。跟隨最新一行時會改 `scrollTop`，截斷時的補償也會改。
- 虛擬列表會自己微調捲動位置幾個像素，兩次捲動之間也會長出新的列，讓位置離開底部。

只看捲動事件，這些變動都會被當成使用者的操作。結果是沒有人動，畫面也會自己暫停。

## 選項

1. **以「不在底部」判斷。** 兩次跟隨之間長出的新列會讓位置離開底部，被誤判成往上捲。
2. **以「捲動位置往上移」判斷。** 虛擬列表的微調會讓位置往上移幾個像素，同樣會誤判。
3. **只看使用者輸入。** 記下滾輪往上、觸控、按住捲軸、方向上鍵、PageUp、Home 的時間。輸入之後的一小段時間內，捲動讓位置往上移並且不在底部，才算使用者往上捲。
4. **使用套件的跟隨選項。** `@tanstack/virtual-core` 有 `followOnAppend` 與 `anchorTo`。這兩個選項只接受設定值，沒有使用者輸入的資訊，分不出捲動是誰造成的，所以沒有採用。

採用選項 3。

## 決定

判斷規則放在 `src/core/followState.ts`，不依賴 Vue，可以直接用假的時間測試。

- 500 ms（`INPUT_WINDOW_MS`）內有使用者輸入，而且這次捲動讓位置往上移、捲動後不在底部，才暫停。
- 捲到底部（距離底部不超過一列）就恢復跟隨。
- 程式主動暫停（行號連結、跳到錯誤）會鎖住。目標靠近結尾時位置會被夾到底部，那次捲動不是使用者回到底部，不能恢復跟隨。鎖住之後，任何使用者的捲動操作（滾輪、觸控、按住捲軸、方向鍵、Space、End）才會解除。
- 「回到最新」會清除輸入的時間窗。剛才的滾輪輸入如果還算數，虛擬列表的下一次微調就會被當成使用者往上捲。
- 程式自己改變捲動位置時（截斷補償），呼叫 `setScrollTop()`，之後的比較以這個位置為準。

事件與跟隨的部分在 `src/composables/useFollow.ts`：

- 事件用 passive 監聽器綁在捲動容器上，不會延遲瀏覽器的捲動。
- 按住捲軸期間，每次捲動都算輸入，因為拖曳可能超過 500 ms。
- 跟隨捲動最多每 250 ms 一次。1 萬行/秒時每一幀都捲，文字會一直跳動。
- 跟隨時把 `scrollTop` 直接設到底部，不用虛擬列表的 `scrollToIndex`。後者會在之後幾幀繼續校正位置，可能和使用者的捲動互相拉扯。列高固定，兩者的結果相同。
- 暫停時記住畫面最上方那一列（以 seq 表示）和往下的偏移量。截斷後用 seq 找回它的位置，畫面不會跳走。

## 驗證

`src/components/__tests__/LogView.follow.spec.ts` 用假的時間測試。實作時做過反向驗證：把判斷換成下列的錯誤寫法，對應的測試會失敗。

- 以「不在底部」判斷：`keeps following when new rows arrive between two follow scrolls`
- 以「捲動位置往上移」判斷：`keeps following when the position moves up a few pixels on its own`
- 回到最新時沒有清除時間窗：`keeps following after jump to latest even if the wheel input was a moment ago`
- 沒有截斷補償：`keeps the reading position when old lines are trimmed while paused`
- 程式暫停後捲到底部仍恢復跟隨：`stays paused after the program pauses, even when the view reaches the bottom`（`src/core/__tests__/followState.spec.ts`）。元件層級的重現是 `LogView.permalink.spec.ts` 的 `stays paused when the target is near the end and the view clamps to the bottom`。jsdom 的 scrollTo 同步送出 scroll 事件，瀏覽器則是非同步，所以這個測試手動補一個 scroll 事件。e2e 的 `opens a line link` 在修正前會失敗：`#L500` 剛好在列表末尾時，打開連結後會回到跟隨中。

e2e（`e2e/follow.spec.ts`）只驗證整個流程：放著不動會一直往下，滾輪往上會暫停，按「回到最新」會恢復。誤判通常只在特定時序下發生，真實瀏覽器裡很難穩定重現，所以 e2e 不是這個行為的主要防護。

## 影響

- 輸入的清單要和實際的操作對應。新增會往上捲的操作時，要同步加進 `useFollow.ts`。
- 程式主動捲到某一行時（之後的行號連結、跳到錯誤），要明確地暫停跟隨，不能靠這裡的輸入判斷。
- 跟隨的頻率上限是視覺上的判斷。bench 沒有切換它的參數；手動比較時，幀 p95 與 long task 沒有差別。有上限時畫面會落後最底部一段，overscan 的列也會多渲染一些，節點數略增。

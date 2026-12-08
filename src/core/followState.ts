/** 使用者輸入之後，多久內的捲動算是使用者造成的。 */
export const INPUT_WINDOW_MS = 500

/**
 * 決定是否跟著最新一行。
 *
 * 捲動事件本身分不出是誰造成的：跟隨時程式會捲動，虛擬列表會自己微調位置，
 * 兩次跟隨捲動之間也會長出新的列。所以只有同時符合以下條件才暫停：
 *
 * - 最近 INPUT_WINDOW_MS 內有使用者輸入（滾輪往上、觸控、按住捲軸、方向鍵）；
 * - 這次捲動讓位置往上移；
 * - 捲動後不在底部。
 *
 * 只要捲到底部就恢復跟隨，但程式主動暫停（pause）之後例外。目標靠近結尾時，
 * 位置會被夾到底部，那次捲動不是使用者造成的，不能據此恢復。暫停會鎖住，
 * 直到使用者有任何捲動操作（見 userInput）或呼叫 resume。
 */
export class FollowState {
  private isFollowing = true
  private lastInputAt = Number.NEGATIVE_INFINITY
  private lastScrollTop = 0
  /** 程式暫停之後為 true：捲到底部不恢復，直到使用者操作。 */
  private held = false

  get following(): boolean {
    return this.isFollowing
  }

  /**
   * 使用者的捲動操作。`up` 為 true 代表可能往上捲，會開啟暫停的時間窗。
   * 任何方向的操作都會解除程式暫停的鎖定，之後捲到底部就會恢復跟隨。
   */
  userInput(now: number, up = true): void {
    this.held = false
    if (up) this.lastInputAt = now
  }

  /** 每個捲動事件呼叫一次。回傳是否改變了跟隨狀態。 */
  scrolled(now: number, scrollTop: number, atBottom: boolean): boolean {
    const movedUp = scrollTop < this.lastScrollTop
    this.lastScrollTop = scrollTop
    const before = this.isFollowing
    if (atBottom && !this.held) {
      this.isFollowing = true
    } else if (this.isFollowing && movedUp && now - this.lastInputAt <= INPUT_WINDOW_MS) {
      this.isFollowing = false
    }
    return this.isFollowing !== before
  }

  /**
   * 恢復跟隨（「回到最新」）。同時清除輸入的時間窗：剛才的滾輪輸入如果還算數，
   * 接下來虛擬列表的一次微調就會被當成使用者又往上捲。
   */
  resume(): void {
    this.isFollowing = true
    this.held = false
    this.lastInputAt = Number.NEGATIVE_INFINITY
  }

  /**
   * 程式主動暫停（行號連結、跳到錯誤）。不看輸入，並且鎖住：在使用者操作之前，
   * 捲到底部不會恢復跟隨。
   */
  pause(): void {
    this.isFollowing = false
    this.held = true
  }

  /** 程式自己改了捲動位置（例如截斷補償），之後的比較以這個位置為準。 */
  setScrollTop(scrollTop: number): void {
    this.lastScrollTop = scrollTop
  }
}

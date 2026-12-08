// jsdom 沒有實作 Element.scrollTo。補上和瀏覽器一樣的行為：
// 把位置限制在可捲動範圍內；位置真的改變時才觸發 scroll 事件（瀏覽器也是如此）。
// 位置不變還送 scroll 的話，virtualizer 會以為正在捲動，暫停手動量測列高。
// 沒有 DOM 的環境（server 的測試跑在 node）略過。
if (typeof HTMLElement !== 'undefined' && typeof HTMLElement.prototype.scrollTo !== 'function') {
  HTMLElement.prototype.scrollTo = function (
    this: HTMLElement,
    optionsOrX?: ScrollToOptions | number,
    y?: number,
  ) {
    const top =
      typeof optionsOrX === 'number' ? (y ?? this.scrollTop) : (optionsOrX?.top ?? this.scrollTop)
    const max = Math.max(0, this.scrollHeight - this.clientHeight)
    const before = this.scrollTop
    this.scrollTop = Math.min(Math.max(0, top), max)
    if (this.scrollTop !== before) this.dispatchEvent(new Event('scroll'))
  } as typeof HTMLElement.prototype.scrollTo
}

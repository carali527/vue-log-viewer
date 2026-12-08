import { request, type ClientRequest, type IncomingMessage } from 'node:http'
import type { EventSourceLike } from '../../src/sources/sseSource'

/**
 * 測試用的 EventSource：用 node:http 讀取 SSE 串流（jsdom 與 Node 22 都沒有可用的 EventSource）。
 * 只處理這個專案用到的部分：message、ping、end 事件，以及 open、error。
 */
export class NodeEventSource implements EventSourceLike {
  onopen: ((event: Event) => void) | null = null
  onerror: ((event: Event) => void) | null = null
  private readonly listeners = new Map<string, ((event: MessageEvent<string>) => void)[]>()
  private readonly request: ClientRequest
  private closed = false
  private failed = false

  constructor(url: string) {
    this.request = request(url, { headers: { Accept: 'text/event-stream' } }, (response) =>
      this.read(response),
    )
    this.request.on('error', () => this.fail())
    this.request.end()
  }

  addEventListener(type: string, listener: (event: MessageEvent<string>) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener])
  }

  close(): void {
    this.closed = true
    this.request.destroy()
  }

  private read(response: IncomingMessage): void {
    if (response.statusCode !== 200) {
      response.resume()
      this.fail()
      return
    }
    this.onopen?.(new Event('open'))
    let buffer = ''
    response.setEncoding('utf8')
    response.on('data', (chunk: string) => {
      buffer += chunk
      let end = buffer.indexOf('\n\n')
      while (end !== -1) {
        this.dispatch(buffer.slice(0, end))
        buffer = buffer.slice(end + 2)
        end = buffer.indexOf('\n\n')
      }
    })
    response.on('end', () => this.fail())
    response.on('aborted', () => this.fail())
    response.on('error', () => this.fail())
    response.on('close', () => this.fail())
  }

  private dispatch(block: string): void {
    let type = 'message'
    const data: string[] = []
    for (const raw of block.split('\n')) {
      if (raw === '' || raw.startsWith(':')) continue
      const colon = raw.indexOf(':')
      const field = colon === -1 ? raw : raw.slice(0, colon)
      const value = colon === -1 ? '' : raw.slice(colon + 1).replace(/^ /, '')
      if (field === 'event') type = value
      else if (field === 'data') data.push(value)
    }
    if (data.length === 0) return
    const event = { data: data.join('\n') } as MessageEvent<string>
    for (const listener of this.listeners.get(type) ?? []) listener(event)
  }

  private fail(): void {
    if (this.closed || this.failed) return
    this.failed = true
    this.onerror?.(new Event('error'))
  }
}

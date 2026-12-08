import type { LogLine } from '@/core/logLine'
import type { SectionTracker } from '@/core/sections'

/** app 其他部分對「存放 log 行的地方」的需求。 */
export interface LogStore {
  /** 所有行。可能是原地修改的同一個陣列；見 `version`。 */
  readonly lines: readonly LogLine[]
  /**
   * `lines` 每次變動都會改變。和 `lines` 一起傳給元件，陣列原地修改時元件才會重新渲染。
   */
  readonly version: number
  readonly length: number
  /** 上次清除以來，為了不超過上限而從前面丟掉的行數。 */
  readonly dropped: number
  /** 區段紀錄，和 buffer 同步更新（寫入時就看過每一行，所以截斷不會漏掉標記）。 */
  readonly sections: SectionTracker
  append(batch: readonly LogLine[]): void
  clear(): void
}

export const LOG_LEVELS = ['ERROR', 'WARN', 'INFO', 'DEBUG'] as const

export type LogLevel = (typeof LOG_LEVELS)[number]

export interface LogLine {
  /** 在串流中的位置，從 0 開始，每行加一。 */
  seq: number
  /** epoch 毫秒。 */
  ts: number
  level: LogLevel
  /** 原始文字，可能含 ANSI 色碼。 */
  text: string
}

/**
 * 超過這個字元數的行，預設只顯示前面一段，其餘要按「展開」。
 * 計算的是去掉色碼之後的字元數。
 */
export const LONG_LINE_LIMIT = 500

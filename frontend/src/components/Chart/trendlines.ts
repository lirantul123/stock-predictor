export type TrendlineMode = 'line' | 'ray' | 'extended' | 'horizontal' | 'vertical' | 'fibonacci' | 'long_box' | 'short_box' | 'poc'

export interface Trendline {
  id: string
  mode: TrendlineMode
  color: string
  lineWidth: 1 | 2 | 3
  price1: number
  price2: number
  time1: number // seconds (UTCTimestamp)
  time2: number
  visible: boolean
  createdAt: number
  label?: string
}

/** Seconds since epoch — used as the lightweight-charts time coordinate. */
export function nowSeconds(): number {
  return Math.floor(Date.now() / 1000)
}

export function createTrendline(
  mode: TrendlineMode,
  price1: number,
  price2: number,
  time1: number,
  time2: number,
  opts: Partial<Omit<Trendline, 'id' | 'mode' | 'price1' | 'price2' | 'time1' | 'time2'>> = {},
): Trendline {
  return {
    id: `tl-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`,
    mode,
    color: opts.color ?? '#f59e0b',
    lineWidth: opts.lineWidth ?? 2,
    price1,
    price2,
    time1,
    time2,
    visible: opts.visible ?? true,
    createdAt: nowSeconds(),
    label: opts.label,
  }
}

import { useEffect, useReducer } from 'react'
import type { IChartApi } from 'lightweight-charts'
import type { ChartSeries } from './trendlineProjection'

interface Candle {
  open: number; high: number; low: number; close: number; volume: number; timestamp: number
}

interface VolumeProfileProps {
  candles: Candle[]
  chart: IChartApi | null
  series: ChartSeries | null
  width: number
  height: number
  numBuckets?: number
  maxBarWidth?: number
}

function calcProfile(candles: Candle[], numBuckets: number) {
  if (!candles.length) return null
  let minP = Infinity, maxP = -Infinity
  for (const c of candles) {
    if (c.low < minP) minP = c.low
    if (c.high > maxP) maxP = c.high
  }
  if (maxP === minP) return null
  const bucketSize = (maxP - minP) / numBuckets
  const vol = new Float64Array(numBuckets)
  const upVol = new Float64Array(numBuckets)

  for (const c of candles) {
    const lo = Math.max(0, Math.floor((c.low - minP) / bucketSize))
    const hi = Math.min(numBuckets - 1, Math.floor((c.high - minP) / bucketSize))
    const levels = Math.max(1, hi - lo + 1)
    const perLevel = c.volume / levels
    const isUp = c.close >= c.open
    for (let i = lo; i <= hi; i++) {
      vol[i] += perLevel
      if (isUp) upVol[i] += perLevel
    }
  }

  let pocIdx = 0
  let maxVol = 0
  for (let i = 0; i < numBuckets; i++) {
    if (vol[i] > maxVol) { maxVol = vol[i]; pocIdx = i }
  }

  return { vol, upVol, minP, maxP, bucketSize, maxVol, pocIdx }
}

export function VolumeProfile({
  candles,
  chart,
  series,
  width,
  height,
  numBuckets = 48,
  maxBarWidth = 60,
}: VolumeProfileProps) {
  const [, repaint] = useReducer((n: number) => n + 1, 0)

  useEffect(() => {
    if (!chart) return
    const h = () => repaint()
    chart.timeScale().subscribeVisibleLogicalRangeChange(h)
    return () => chart.timeScale().unsubscribeVisibleLogicalRangeChange(h)
  }, [chart])

  if (!chart || !series || !candles.length || width === 0 || height === 0) return null

  const profile = calcProfile(candles, numBuckets)
  if (!profile) return null

  const { vol, upVol, minP, bucketSize, maxVol, pocIdx } = profile
  const axisWidth = chart.priceScale('right').width()
  const plotWidth = Math.max(0, width - axisWidth)
  const x0 = plotWidth - maxBarWidth

  const fmtPrice = (p: number) => p >= 10000 ? p.toFixed(0) : p >= 100 ? p.toFixed(2) : p.toFixed(3)

  return (
    <svg
      className="pointer-events-none absolute inset-0 z-[5]"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true"
    >
      {Array.from({ length: numBuckets }, (_, i) => {
        const price = minP + i * bucketSize + bucketSize / 2
        const y = series.priceToCoordinate(price)
        if (y == null) return null
        const barH = Math.max(1, Math.abs(series.priceToCoordinate(minP + (i + 1) * bucketSize) ?? y + 2) - y - 1)
        const totalW = (vol[i] / maxVol) * maxBarWidth
        const upW = (upVol[i] / maxVol) * maxBarWidth
        const isPoc = i === pocIdx

        return (
          <g key={i}>
            {/* Down volume (red) */}
            <rect x={x0} y={y} width={totalW} height={barH}
              fill={isPoc ? '#f59e0b' : '#ef5350'} opacity={isPoc ? 0.75 : 0.25} />
            {/* Up volume (green) overlaid */}
            <rect x={x0} y={y} width={upW} height={barH}
              fill={isPoc ? '#fbbf24' : '#26a69a'} opacity={isPoc ? 0.85 : 0.3} />
          </g>
        )
      })}

      {/* POC label */}
      {(() => {
        const pocPrice = minP + pocIdx * bucketSize + bucketSize / 2
        const y = series.priceToCoordinate(pocPrice)
        if (y == null) return null
        const label = `POC ${fmtPrice(pocPrice)}`
        return (
          <g>
            <line x1={x0 - 40} y1={y} x2={plotWidth} y2={y} stroke="#f59e0b" strokeWidth={1} strokeDasharray="4 3" opacity={0.9} />
            <rect x={x0 - 42 - label.length * 6.5} y={y - 8} width={label.length * 6.5 + 6} height={14} rx={2} fill="#f59e0b" opacity={0.9} />
            <text x={x0 - 39 - label.length * 6.5} y={y + 3.5} fontSize={9} fontFamily="ui-monospace,monospace" fill="#000" fontWeight="700">{label}</text>
          </g>
        )
      })()}
    </svg>
  )
}

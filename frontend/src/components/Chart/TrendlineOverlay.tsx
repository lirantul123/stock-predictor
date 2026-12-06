import { useEffect, useReducer } from 'react'
import type { IChartApi, UTCTimestamp } from 'lightweight-charts'
import type { Trendline, TrendlineMode } from './trendlines'
import { projectTrendline, type ChartSeries } from './trendlineProjection'

export interface PreviewLine {
  mode: TrendlineMode
  start: { time: number; price: number }
  end: { time: number; price: number }
}

interface TrendlineOverlayProps {
  chart: IChartApi | null
  series: ChartSeries | null
  lines: Trendline[]
  width: number
  height: number
  preview?: PreviewLine | null
  selectedId?: string | null
}

function fmtPrice(p: number): string {
  if (p >= 10000) return p.toFixed(0)
  if (p >= 100) return p.toFixed(2)
  if (p >= 1) return p.toFixed(3)
  return p.toFixed(5)
}

const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1.0]
const FIB_COLORS = ['#ef5350', '#ff9800', '#ffeb3b', '#26a69a', '#42a5f5', '#7e57c2', '#ef5350']

function FibonacciLines({ line, series, plotWidth }: {
  line: Trendline; series: ChartSeries; chart?: IChartApi; plotWidth: number; height?: number
}) {
  const range = line.price1 - line.price2
  return (
    <>
      {FIB_LEVELS.map((level, i) => {
        const price = line.price2 + range * level
        const y = series.priceToCoordinate(price)
        if (y == null) return null
        const color = FIB_COLORS[i]
        const label = `${(level * 100).toFixed(1)}% · ${fmtPrice(price)}`
        return (
          <g key={level}>
            <line x1={0} y1={y} x2={plotWidth} y2={y} stroke={color} strokeWidth={1} strokeDasharray="4 3" opacity={0.8} />
            <rect x={2} y={y - 8} width={label.length * 6 + 6} height={14} rx={2} fill={color} opacity={0.15} />
            <text x={5} y={y + 3} fontSize={9} fontFamily="ui-monospace,monospace" fill={color} fontWeight="600">
              {label}
            </text>
          </g>
        )
      })}
      {/* Shaded zone between 38.2% and 61.8% */}
      {(() => {
        const y1 = series.priceToCoordinate(line.price2 + range * 0.382)
        const y2 = series.priceToCoordinate(line.price2 + range * 0.618)
        if (y1 == null || y2 == null) return null
        return (
          <rect x={0} y={Math.min(y1, y2)} width={plotWidth} height={Math.abs(y2 - y1)}
            fill="#42a5f5" opacity={0.04} />
        )
      })()}
    </>
  )
}

function PositionBox({ line, series, chart, plotWidth }: {
  line: Trendline; series: ChartSeries; chart: IChartApi; plotWidth: number; height?: number
}) {
  const isLong = line.mode === 'long_box'
  const rr = 2

  // Auto-detect direction from click order:
  // Long: entry=price1, SL should be below → if price2 < price1 it's SL, else treat price2 as TP
  // Short: entry=price1, SL should be above → if price2 > price1 it's SL, else treat price2 as TP
  const entryPrice = line.price1
  const secondPrice = line.price2
  let slPrice: number, tpPrice: number

  if (isLong) {
    if (secondPrice < entryPrice) {
      // second click is SL (below entry) — normal long setup
      slPrice = secondPrice
      tpPrice = entryPrice + (entryPrice - slPrice) * rr
    } else {
      // second click is TP (above entry) — back-calculate SL
      tpPrice = secondPrice
      slPrice = entryPrice - (tpPrice - entryPrice) / rr
    }
  } else {
    if (secondPrice > entryPrice) {
      // second click is SL (above entry) — normal short setup
      slPrice = secondPrice
      tpPrice = entryPrice - (slPrice - entryPrice) * rr
    } else {
      // second click is TP (below entry) — back-calculate SL
      tpPrice = secondPrice
      slPrice = entryPrice + (entryPrice - tpPrice) / rr
    }
  }

  const entryY = series.priceToCoordinate(entryPrice)
  const slY = series.priceToCoordinate(slPrice)
  const tpY = series.priceToCoordinate(tpPrice)
  if (entryY == null || slY == null || tpY == null) return null

  const x0 = line.time1 ? (chart.timeScale().timeToCoordinate(line.time1 as UTCTimestamp) ?? 0) : 0
  const boxW = Math.max(0, plotWidth - x0)

  const lossColor = '#ef5350'
  const gainColor = '#26a69a'

  return (
    <g>
      {/* SL zone */}
      <rect x={x0} y={Math.min(entryY, slY)} width={boxW} height={Math.abs(slY - entryY)}
        fill={lossColor} opacity={0.12} />
      {/* TP zone */}
      <rect x={x0} y={Math.min(entryY, tpY)} width={boxW} height={Math.abs(tpY - entryY)}
        fill={gainColor} opacity={0.12} />
      {/* Entry line */}
      <line x1={x0} y1={entryY} x2={plotWidth} y2={entryY} stroke="#9aa3b2" strokeWidth={1.5} />
      {/* SL line */}
      <line x1={x0} y1={slY} x2={plotWidth} y2={slY} stroke={lossColor} strokeWidth={1} strokeDasharray="4 3" />
      {/* TP line */}
      <line x1={x0} y1={tpY} x2={plotWidth} y2={tpY} stroke={gainColor} strokeWidth={1} strokeDasharray="4 3" />
      {/* Labels */}
      {[
        { y: entryY, label: `Entry ${fmtPrice(entryPrice)}`, color: '#9aa3b2' },
        { y: slY, label: `SL ${fmtPrice(slPrice)}`, color: lossColor },
        { y: tpY, label: `TP ${fmtPrice(tpPrice)} (${rr}R)`, color: gainColor },
      ].map(({ y, label, color }) => (
        <g key={label} transform={`translate(${Math.min(plotWidth - 2, x0 + 4)}, ${y})`}>
          <rect x={-1} y={-8} width={label.length * 6 + 6} height={14} rx={2} fill={color} opacity={0.2} />
          <text x={2} y={3.5} fontSize={9} fontFamily="ui-monospace,monospace" fill={color} fontWeight="700">{label}</text>
        </g>
      ))}
      {/* Direction badge */}
      <text x={x0 + 6} y={Math.min(entryY, tpY) + 14} fontSize={11} fontWeight="800"
        fill={gainColor} opacity={0.7}>{isLong ? '▲ LONG' : '▼ SHORT'}</text>
    </g>
  )
}

export function TrendlineOverlay({ chart, series, lines, width, height, preview, selectedId }: TrendlineOverlayProps) {
  const [, repaint] = useReducer((n: number) => n + 1, 0)

  useEffect(() => {
    if (!chart) return
    const handler = () => repaint()
    const timeScale = chart.timeScale()
    timeScale.subscribeVisibleLogicalRangeChange(handler)
    return () => timeScale.unsubscribeVisibleLogicalRangeChange(handler)
  }, [chart])

  if (!chart || !series || width === 0 || height === 0) return null

  const axisWidth = chart.priceScale('right').width()
  const plotWidth = Math.max(0, width - axisWidth)

  const hasContent = lines.some((l) => l.visible) || preview
  if (!hasContent) return null

  return (
    <svg
      className="pointer-events-none absolute inset-0 z-10"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true"
    >
      {lines.map((line) => {
        if (!line.visible) return null
        const sel = line.id === selectedId

        // Fibonacci retracement
        if (line.mode === 'fibonacci') {
          return (
            <g key={line.id} opacity={sel ? 1 : 0.9}>
              {sel && <rect x={0} y={0} width={plotWidth} height={height} fill="#fff" opacity={0.03} />}
              <FibonacciLines line={line} series={series} chart={chart} plotWidth={plotWidth} height={height} />
            </g>
          )
        }

        // Long / short position box
        if (line.mode === 'long_box' || line.mode === 'short_box') {
          return (
            <g key={line.id} opacity={sel ? 1 : 0.9}>
              {sel && <rect x={0} y={0} width={plotWidth} height={height} fill="#fff" opacity={0.03} />}
              <PositionBox line={line} series={series} chart={chart} plotWidth={plotWidth} height={height} />
            </g>
          )
        }

        // POC — styled horizontal line
        if (line.mode === 'poc') {
          const y = series.priceToCoordinate(line.price1)
          if (y == null) return null
          const label = `POC · ${fmtPrice(line.price1)}`
          return (
            <g key={line.id}>
              {sel && <line x1={0} y1={y} x2={plotWidth} y2={y} stroke="#f59e0b" strokeWidth={6} opacity={0.2} />}
              <line x1={0} y1={y} x2={plotWidth} y2={y} stroke="#f59e0b" strokeWidth={1.5} strokeDasharray="6 3" />
              <circle cx={8} cy={y} r={3} fill="#f59e0b" />
              <rect x={14} y={y - 8} width={label.length * 6.5 + 6} height={14} rx={2} fill="#f59e0b" opacity={0.9} />
              <text x={17} y={y + 3.5} fontSize={9} fontFamily="ui-monospace,monospace" fill="#000" fontWeight="700">{label}</text>
            </g>
          )
        }

        // Standard lines
        const projected = projectTrendline(line, chart, series, plotWidth, height)
        if (!projected) return null
        const { a, b } = projected

        const labelX = a.x > b.x ? a.x : b.x
        const labelY = a.x > b.x ? a.y : b.y
        const showLabel = line.mode !== 'vertical'
        const labelPrice = line.mode === 'horizontal' ? line.price1 : line.price2

        return (
          <g key={line.id}>
            {sel && <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={line.color} strokeWidth={line.lineWidth + 5} opacity={0.2} strokeLinecap="round" />}
            <line
              x1={a.x} y1={a.y} x2={b.x} y2={b.y}
              stroke={line.color}
              strokeWidth={line.lineWidth}
              strokeLinecap="round"
              strokeDasharray={line.mode === 'extended' ? '6 4' : undefined}
            />
            {showLabel && (
              <g transform={`translate(${Math.min(plotWidth - 2, labelX)}, ${labelY})`}>
                <rect x={-1} y={-8} width={fmtPrice(labelPrice).length * 6.5 + 8} height={16} rx={3}
                  fill={line.color} opacity={0.85} />
                <text x={3} y={4.5} fontSize={10} fontFamily="ui-monospace,monospace" fill="#000" fontWeight="600">
                  {fmtPrice(labelPrice)}
                </text>
              </g>
            )}
          </g>
        )
      })}

      {/* Ghost / rubber-band preview while drawing second point */}
      {preview && (() => {
        if (preview.mode === 'fibonacci') {
          const ghost: Trendline = {
            id: '__preview__', mode: 'fibonacci', color: '#f59e0b', lineWidth: 1,
            price1: preview.start.price, price2: preview.end.price,
            time1: preview.start.time, time2: preview.end.time, visible: true, createdAt: 0,
          }
          return <g opacity={0.5}><FibonacciLines line={ghost} series={series} chart={chart} plotWidth={plotWidth} height={height} /></g>
        }
        if (preview.mode === 'long_box' || preview.mode === 'short_box') {
          const ghost: Trendline = {
            id: '__preview__', mode: preview.mode, color: '#f59e0b', lineWidth: 1,
            price1: preview.start.price, price2: preview.end.price,
            time1: preview.start.time, time2: preview.end.time, visible: true, createdAt: 0,
          }
          return <g opacity={0.6}><PositionBox line={ghost} series={series} chart={chart} plotWidth={plotWidth} height={height} /></g>
        }
        const ghost: Trendline = {
          id: '__preview__', mode: preview.mode, color: '#f59e0b', lineWidth: 1,
          price1: preview.start.price, price2: preview.end.price,
          time1: preview.start.time, time2: preview.end.time, visible: true, createdAt: 0,
        }
        const proj = projectTrendline(ghost, chart, series, plotWidth, height)
        if (!proj) return null
        const { a, b } = proj
        return (
          <g opacity={0.55}>
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#f59e0b" strokeWidth={1.5} strokeLinecap="round" strokeDasharray="5 3" />
            <circle cx={a.x} cy={a.y} r={3} fill="#f59e0b" />
          </g>
        )
      })()}
    </svg>
  )
}

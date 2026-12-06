import { useEffect, useReducer } from 'react'
import type { IChartApi } from 'lightweight-charts'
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
}

function fmtPrice(p: number): string {
  if (p >= 10000) return p.toFixed(0)
  if (p >= 100) return p.toFixed(2)
  if (p >= 1) return p.toFixed(3)
  return p.toFixed(5)
}

export function TrendlineOverlay({ chart, series, lines, width, height, preview }: TrendlineOverlayProps) {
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
        const projected = projectTrendline(line, chart, series, plotWidth, height)
        if (!projected) return null
        const { a, b } = projected

        // Price label: show at the right end, clamped to plot area
        const labelX = Math.min(a.x, b.x) === b.x ? a.x : b.x
        const labelY = Math.min(a.x, b.x) === b.x ? a.y : b.y
        const showLabel = line.mode !== 'vertical'
        const labelPrice = line.mode === 'horizontal' ? line.price1 : line.price2

        return (
          <g key={line.id}>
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
        const ghost: Trendline = {
          id: '__preview__',
          mode: preview.mode,
          color: '#f59e0b',
          lineWidth: 1,
          price1: preview.start.price,
          price2: preview.end.price,
          time1: preview.start.time,
          time2: preview.end.time,
          visible: true,
          createdAt: 0,
        }
        const proj = projectTrendline(ghost, chart, series, plotWidth, height)
        if (!proj) return null
        const { a, b } = proj
        return (
          <g opacity={0.55}>
            <line
              x1={a.x} y1={a.y} x2={b.x} y2={b.y}
              stroke="#f59e0b"
              strokeWidth={1.5}
              strokeLinecap="round"
              strokeDasharray="5 3"
            />
            <circle cx={a.x} cy={a.y} r={3} fill="#f59e0b" />
          </g>
        )
      })()}
    </svg>
  )
}

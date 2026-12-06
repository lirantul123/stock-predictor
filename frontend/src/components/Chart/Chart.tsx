import { useEffect, useRef, useState, useCallback } from 'react'
import {
  createChart,
  IChartApi,
  ISeriesApi,
  CandlestickData,
  HistogramData,
  LineData,
  UTCTimestamp,
  ChartOptions,
  DeepPartial,
  LineStyle,
  LineWidth,
  ColorType,
  MouseEventParams,
  IPriceLine,
} from 'lightweight-charts'
import type { PricePoint, PredictionPoint } from '../../types'
import { cn, formatTimestamp, formatVolume as formatVolumeLabel } from '../../utils/helpers'
import { userTimeZone } from '../../utils/market'
import { useUIStore } from '../../stores'
import type { ChartType } from './chartTypes'
import { TrendlineOverlay, type PreviewLine } from './TrendlineOverlay'
import { hitTestTrendline } from './trendlineProjection'
import { createTrendline } from './trendlines'
import type { Trendline } from './trendlines'
import type { DrawingMode } from './TrendlineToolbar'

interface LegendData {
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

interface ChartProps {
  data: PricePoint[]
  symbol?: string
  predictions?: PredictionPoint[]
  enabledIndicators?: string[]
  volume?: boolean
  height?: number
  className?: string
  chartType?: ChartType
  onReady?: (api: IChartApi | null) => void
  /** Active drawing mode; 'none' disables drawing. */
  drawingMode?: DrawingMode
  /** User trendlines; toggled by the toolbar. */
  trendlines?: Trendline[]
  onTrendlinesChange?: (lines: Trendline[]) => void
  /** Fired when the user picks a drawing mode from the toolbar. */
  onDrawingModeChange?: (mode: DrawingMode) => void
}

const EMPTY_INDICATORS: string[] = []
const EMPTY_LINES: Trendline[] = []

export function Chart({
  data,
  symbol,
  predictions,
  enabledIndicators = EMPTY_INDICATORS,
  volume = true,
  height,
  className,
  chartType = 'candles',
  onReady,
  drawingMode = 'none',
  trendlines = EMPTY_LINES,
  onTrendlinesChange,
  onDrawingModeChange,
}: ChartProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const seriesRef = useRef<ISeriesApi<'Candlestick'> | ISeriesApi<'Line'> | ISeriesApi<'Area'> | null>(null)
  const lastPriceLineRef = useRef<IPriceLine | null>(null)
  const [legend, setLegend] = useState<LegendData | null>(null)
  const [plotSize, setPlotSize] = useState({ width: 0, height: 0 })

  // Drawing state lives in refs so the chart is not torn down and rebuilt every
  // time a line is added or the drawing mode changes — a rebuild resets pan/zoom.
  const trendlinesRef = useRef<Trendline[]>(trendlines)
  const onTrendlinesChangeRef = useRef(onTrendlinesChange)
  trendlinesRef.current = trendlines
  onTrendlinesChangeRef.current = onTrendlinesChange
  const onDrawingModeChangeRef = useRef(onDrawingModeChange)
  onDrawingModeChangeRef.current = onDrawingModeChange
  const drawingModeRef = useRef(drawingMode)
  drawingModeRef.current = drawingMode
  const pendingStartRef = useRef<{ time: number; price: number } | null>(null)
  const [drawPreview, setDrawPreview] = useState<PreviewLine | null>(null)
  const plotSizeRef = useRef(plotSize)
  plotSizeRef.current = plotSize

  // Reset pending start when drawing mode changes so stale first-clicks don't carry over
  useEffect(() => {
    pendingStartRef.current = null
    setDrawPreview(null)
  }, [drawingMode])
  const theme = useUIStore((s) => s.settings.theme)
  const isDark = theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  const chartBg = isDark ? '#08090b' : '#f8fafc'
  const chartText = isDark ? '#8b919e' : '#475569'
  const chartGrid = isDark ? '#15171c' : '#e2e8f0'
  const chartBorder = isDark ? '#1a1d23' : '#cbd5e1'

  const normalize = useCallback((points: PricePoint[]): PricePoint[] => {
    const seen = new Set<number>()
    return points
      .filter((p) => {
        if (seen.has(p.timestamp)) return false
        seen.add(p.timestamp)
        return true
      })
      .sort((a, b) => a.timestamp - b.timestamp)
  }, [])

  const formatData = useCallback(
    (points: PricePoint[]): CandlestickData[] =>
      normalize(points).map((p) => ({
        time: (p.timestamp / 1000) as UTCTimestamp,
        open: p.open,
        high: p.high,
        low: p.low,
        close: p.close,
      })),
    [normalize]
  )

  const formatLine = useCallback(
    (points: PricePoint[]): LineData[] =>
      normalize(points).map((p) => ({
        time: (p.timestamp / 1000) as UTCTimestamp,
        value: p.close,
      })),
    [normalize]
  )

  const formatVolumeData = useCallback(
    (points: PricePoint[]): HistogramData[] =>
      normalize(points).map((p) => ({
        time: (p.timestamp / 1000) as UTCTimestamp,
        value: p.volume,
        color: p.close >= p.open ? 'rgba(16, 185, 129, 0.45)' : 'rgba(239, 68, 68, 0.45)',
      })),
    [normalize]
  )

  const formatPrediction = useCallback(
    (points: PredictionPoint[]): LineData[] =>
      points.map((p) => ({
        time: (new Date(p.date).getTime() / 1000) as UTCTimestamp,
        value: p.predictedClose,
      })),
    []
  )

  const formatBands = useCallback(
    (points: PredictionPoint[], bound: 'upperBound' | 'lowerBound'): LineData[] =>
      points.map((p) => ({
        time: (new Date(p.date).getTime() / 1000) as UTCTimestamp,
        value: p[bound],
      })),
    []
  )

  const formatSMA = useCallback((points: PricePoint[], period: number): LineData[] => {
    const result: LineData[] = []
    if (points.length < period) return result
    for (let i = period - 1; i < points.length; i++) {
      let sum = 0
      for (let j = 0; j < period; j++) sum += points[i - j].close
      result.push({
        time: (points[i].timestamp / 1000) as UTCTimestamp,
        value: sum / period,
      })
    }
    return result
  }, [])

  const formatEMA = useCallback((points: PricePoint[], period: number): LineData[] => {
    const result: LineData[] = []
    if (points.length < period) return result
    const multiplier = 2 / (period + 1)
    let ema = points[0].close
    points.forEach((p, i) => {
      ema = i === 0 ? p.close : (p.close - ema) * multiplier + ema
      if (i >= period - 1) {
        result.push({
          time: (p.timestamp / 1000) as UTCTimestamp,
          value: ema,
        })
      }
    })
    return result
  }, [])

  const formatBollinger = useCallback((points: PricePoint[], period = 20, stdDev = 2) => {
    const upper: LineData[] = []
    const middle: LineData[] = []
    const lower: LineData[] = []
    if (points.length < period) return { upper, middle, lower }

    for (let i = period - 1; i < points.length; i++) {
      const window = points.slice(i - period + 1, i + 1)
      const mean = window.reduce((sum, p) => sum + p.close, 0) / period
      const variance = window.reduce((sum, p) => sum + (p.close - mean) ** 2, 0) / period
      const deviation = Math.sqrt(variance) * stdDev
      const time = (points[i].timestamp / 1000) as UTCTimestamp
      upper.push({ time, value: mean + deviation })
      middle.push({ time, value: mean })
      lower.push({ time, value: mean - deviation })
    }

    return { upper, middle, lower }
  }, [])

  useEffect(() => {
    if (!containerRef.current) return

    const chart = createChart(containerRef.current, {
      layout: {
        background: { type: ColorType.Solid, color: chartBg },
        textColor: chartText,
        fontFamily: 'Inter, system-ui, sans-serif',
        fontSize: 11,
      },
      grid: {
        vertLines: { color: chartGrid },
        horzLines: { color: chartGrid },
      },
      rightPriceScale: {
        borderColor: chartBorder,
        scaleMargins: { top: 0.12, bottom: 0.12 },
        autoScale: true,
      },
      timeScale: {
        borderColor: chartBorder,
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 12,
        barSpacing: 8,
        minBarSpacing: 3,
        // Show the axis in the viewer's local timezone instead of UTC, so
        // "09:30" reads as 09:30 wherever they are.
        timeZone: userTimeZone(),
      },
      crosshair: {
        mode: 1,
        vertLine: { color: '#64748b', width: 1, style: LineStyle.Dotted },
        horzLine: { color: '#64748b', width: 1, style: LineStyle.Dotted },
      },
      handleScroll: {
        mouseWheel: true,
        pressedMouseMove: true,
        horzTouchDrag: true,
        vertTouchDrag: true,
      },
      handleScale: {
        axisPressedMouseMove: true,
        mouseWheel: true,
        pinch: true,
      },
      watermark: {
        visible: false,
      },
      attributionLogo: false,
    } as DeepPartial<ChartOptions>)

    chartRef.current = chart
    onReady?.(chart)

    if (height) chart.applyOptions({ height })

    let mainSeries: ISeriesApi<'Candlestick'> | ISeriesApi<'Line'> | ISeriesApi<'Area'>

    if (chartType === 'candles') {
      const series = chart.addCandlestickSeries({
        upColor: '#26a69a',
        downColor: '#ef5350',
        borderUpColor: '#26a69a',
        borderDownColor: '#ef5350',
        wickUpColor: '#26a69a',
        wickDownColor: '#ef5350',
        priceScaleId: 'right',
      })
      series.setData(formatData(data))
      mainSeries = series
    } else if (chartType === 'line') {
      const series = chart.addLineSeries({
        color: '#60a5fa',
        lineWidth: 2 as LineWidth,
        priceScaleId: 'right',
        title: symbol ? `${symbol} close` : 'Close',
      })
      series.setData(formatLine(data))
      mainSeries = series
    } else {
      const series = chart.addAreaSeries({
        topColor: 'rgba(59, 130, 246, 0.32)',
        bottomColor: 'rgba(59, 130, 246, 0.02)',
        lineColor: '#60a5fa',
        lineWidth: 2 as LineWidth,
        priceScaleId: 'right',
        title: symbol ? `${symbol} close` : 'Close',
      })
      series.setData(formatLine(data))
      mainSeries = series
    }

    seriesRef.current = mainSeries

    if (data.length > 0) {
      const last = data[data.length - 1]
      lastPriceLineRef.current = mainSeries.createPriceLine({
        price: last.close,
        color: last.close >= last.open ? '#26a69a' : '#ef5350',
        lineWidth: 1 as LineWidth,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: 'Last',
      })
    }

    if (volume) {
      const volumeSeries = chart.addHistogramSeries({
        color: '#64748b',
        priceFormat: { type: 'volume' },
        priceScaleId: 'volume',
      })
      volumeSeries.setData(formatVolumeData(data))
      chart.priceScale('volume').applyOptions({
        scaleMargins: { top: 0.82, bottom: 0 },
        borderVisible: false,
      })
    }

    if (enabledIndicators.includes('sma')) {
      if (formatSMA(data, 20).length > 0) {
        chart.addLineSeries({
          color: '#f59e0b',
          lineWidth: 1 as LineWidth,
          priceScaleId: 'right',
          title: 'SMA 20',
        }).setData(formatSMA(data, 20))
      }
      if (formatSMA(data, 50).length > 0) {
        chart.addLineSeries({
          color: '#8b5cf6',
          lineWidth: 1 as LineWidth,
          priceScaleId: 'right',
          title: 'SMA 50',
        }).setData(formatSMA(data, 50))
      }
    }

    if (enabledIndicators.includes('ema')) {
      if (formatEMA(data, 20).length > 0) {
        chart.addLineSeries({
          color: '#22d3ee',
          lineWidth: 1 as LineWidth,
          lineStyle: LineStyle.Dashed,
          priceScaleId: 'right',
          title: 'EMA 20',
        }).setData(formatEMA(data, 20))
      }
      if (formatEMA(data, 50).length > 0) {
        chart.addLineSeries({
          color: '#f472b6',
          lineWidth: 1 as LineWidth,
          lineStyle: LineStyle.Dashed,
          priceScaleId: 'right',
          title: 'EMA 50',
        }).setData(formatEMA(data, 50))
      }
    }

    if (enabledIndicators.includes('bollingerBands')) {
      const bands = formatBollinger(data)
      if (bands.upper.length > 0) {
        chart.addLineSeries({
          color: 'rgba(139, 92, 246, 0.45)',
          lineWidth: 1 as LineWidth,
          lineStyle: LineStyle.Dotted,
          priceScaleId: 'right',
          title: 'BB Upper',
        }).setData(bands.upper)
        chart.addLineSeries({
          color: 'rgba(139, 92, 246, 0.3)',
          lineWidth: 1 as LineWidth,
          lineStyle: LineStyle.Dotted,
          priceScaleId: 'right',
          title: 'BB Middle',
        }).setData(bands.middle)
        chart.addLineSeries({
          color: 'rgba(139, 92, 246, 0.45)',
          lineWidth: 1 as LineWidth,
          lineStyle: LineStyle.Dotted,
          priceScaleId: 'right',
          title: 'BB Lower',
        }).setData(bands.lower)
      }
    }

    if (predictions && predictions.length > 0) {
      const predictionSeries = chart.addLineSeries({
        color: '#a78bfa',
        lineWidth: 2 as LineWidth,
        lineStyle: LineStyle.Dashed,
        priceScaleId: 'right',
        title: 'Forecast',
      })
      predictionSeries.setData(formatPrediction(predictions))

      const upperSeries = chart.addLineSeries({
        color: 'rgba(167, 139, 250, 0.35)',
        lineWidth: 1 as LineWidth,
        lineStyle: LineStyle.Dotted,
        priceScaleId: 'right',
        title: 'Upper',
      })
      upperSeries.setData(formatBands(predictions, 'upperBound'))

      const lowerSeries = chart.addLineSeries({
        color: 'rgba(167, 139, 250, 0.35)',
        lineWidth: 1 as LineWidth,
        lineStyle: LineStyle.Dotted,
        priceScaleId: 'right',
        title: 'Lower',
      })
      lowerSeries.setData(formatBands(predictions, 'lowerBound'))

      const target = predictions[predictions.length - 1]
      predictionSeries.createPriceLine({
        price: target.predictedClose,
        color: '#a78bfa',
        lineWidth: 1 as LineWidth,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: 'Target',
      })
    }

    const pointsByTime = new Map(data.map((p) => [p.timestamp / 1000, p]))

    chart.subscribeCrosshairMove((param: MouseEventParams) => {
      if (!param.time) {
        setLegend(null)
        return
      }
      const point = pointsByTime.get(Number(param.time))
      setLegend(
        point
          ? {
              time: point.timestamp,
              open: point.open,
              high: point.high,
              low: point.low,
              close: point.close,
              volume: point.volume,
            }
          : null
      )
    })

    let resizeFrame = 0
    const handleResize = () => {
      cancelAnimationFrame(resizeFrame)
      resizeFrame = requestAnimationFrame(() => {
        if (!containerRef.current) return
        const width = containerRef.current.clientWidth
        const nextHeight = height ?? containerRef.current.clientHeight
        chart.applyOptions({ width, height: nextHeight })
        setPlotSize({ width, height: nextHeight })
      })
    }

    const resizeObserver = new ResizeObserver(handleResize)
    resizeObserver.observe(containerRef.current)
    // Prime the overlay size on mount; ResizeObserver fires once immediately,
    // but the first paint can happen before that callback runs.
    setPlotSize({
      width: containerRef.current.clientWidth,
      height: height ?? containerRef.current.clientHeight,
    })

    // --- Drawing: click to place first point, click again to finish ---
    // Uses refs so switching tools never rebuilds the chart.
    chart.subscribeClick((param: MouseEventParams) => {
      const dm = drawingModeRef.current
      if (dm === 'none') return
      if (!param.point || !param.time) return

      if (dm === 'erase') {
        if (!seriesRef.current) return
        const id = hitTestTrendline(
          trendlinesRef.current,
          chart,
          seriesRef.current,
          { x: param.point.x, y: param.point.y },
          plotSizeRef.current.width,
          plotSizeRef.current.height,
          12,
        )
        if (id) onTrendlinesChangeRef.current?.(trendlinesRef.current.filter((l) => l.id !== id))
        return
      }

      const price = mainSeries?.coordinateToPrice(param.point.y)
      if (price == null || !isFinite(price)) return
      const time = Number(param.time) as UTCTimestamp

      if (dm === 'horizontal' || dm === 'vertical' || dm === 'poc') {
        onTrendlinesChangeRef.current?.([...trendlinesRef.current, createTrendline(dm, price, price, time, time)])
        onDrawingModeChangeRef.current?.('none')
        setDrawPreview(null)
        return
      }

      if (!pendingStartRef.current) {
        pendingStartRef.current = { time, price }
      } else {
        const st = pendingStartRef.current
        onTrendlinesChangeRef.current?.([...trendlinesRef.current, createTrendline(dm, st.price, price, st.time, time)])
        pendingStartRef.current = null
        setDrawPreview(null)
        onDrawingModeChangeRef.current?.('none')
      }
    })

    // Ghost / rubber-band preview while placing second point
    chart.subscribeCrosshairMove((param: MouseEventParams) => {
      const dm = drawingModeRef.current
      if (dm === 'none' || dm === 'erase' || dm === 'horizontal' || dm === 'vertical' || dm === 'poc') return
      const st = pendingStartRef.current
      if (!st || !param.point || !param.time || !mainSeries) return
      const price = mainSeries.coordinateToPrice(param.point.y)
      if (price == null) return
      setDrawPreview({
        mode: dm,
        start: st,
        end: { time: Number(param.time), price },
      })
    })

    return () => {
      cancelAnimationFrame(resizeFrame)
      resizeObserver.disconnect()
      lastPriceLineRef.current = null
      seriesRef.current = null
      chart.remove()
      chartRef.current = null
      onReady?.(null)
    }
    // The formatters below are stable (useCallback with [] deps) and the theme
    // colours are derived values; including them would force the chart to
    // rebuild on every parent render, which is what caused the render loop.
    // Trendlines are read through refs (see above) so adding a line does not
    // reset the user's pan/zoom.
    // drawingMode is intentionally excluded — it's read via drawingModeRef so changing
    // the active tool does not rebuild the chart (which would reset pan/zoom).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, symbol, predictions, enabledIndicators, volume, height, chartType, isDark])

  return (
    <div className={cn('relative w-full h-full', className)}>
      <div ref={containerRef} className="w-full h-full" style={height ? { height } : undefined} />

      <TrendlineOverlay
        chart={chartRef.current}
        series={seriesRef.current}
        lines={trendlines}
        width={plotSize.width}
        height={plotSize.height}
        preview={drawPreview}
      />


      {symbol && (
        <div className="pointer-events-none absolute inset-0 z-10 flex select-none items-center justify-center">
          <span className="chart-watermark-symbol text-5xl font-bold tracking-tight sm:text-6xl">
            {symbol}
          </span>
        </div>
      )}

      {legend && (
        <div className="pointer-events-none absolute bottom-9 left-3 z-10 flex items-center gap-3 rounded-lg border border-slate-800/70 bg-slate-950/75 px-3 py-1.5 font-mono text-[11px] backdrop-blur">
          <span className="text-slate-500">
            {formatTimestamp(legend.time * 1000, {
              month: 'short',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            })}
          </span>
          <span className="text-slate-500">
            O <span className={legend.close >= legend.open ? 'text-green-400' : 'text-red-400'}>{legend.open.toFixed(2)}</span>
          </span>
          <span className="text-slate-500">
            H <span className={legend.close >= legend.open ? 'text-green-400' : 'text-red-400'}>{legend.high.toFixed(2)}</span>
          </span>
          <span className="text-slate-500">
            L <span className={legend.close >= legend.open ? 'text-green-400' : 'text-red-400'}>{legend.low.toFixed(2)}</span>
          </span>
          <span className="text-slate-500">
            C <span className={legend.close >= legend.open ? 'text-green-400' : 'text-red-400'}>{legend.close.toFixed(2)}</span>
          </span>
          <span className="text-slate-500">
            V <span className="text-slate-300">{formatVolumeLabel(legend.volume)}</span>
          </span>
        </div>
      )}
    </div>
  )
}
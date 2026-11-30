import { useState, useCallback, useEffect, useRef } from 'react'
import {
  createChart,
  ColorType,
  CrosshairMode,
  LineStyle,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from 'lightweight-charts'
import { api } from '../../services/api'
import { cn, formatPrice } from '../../utils/helpers'
import { toast } from '../../stores/toast'

interface PricePoint {
  timestamp: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

interface Scenario {
  symbol: string
  history: PricePoint[]
  cutoff: number
}

type Side = 'long' | 'short'

export function PracticeTrading() {
  const containerRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const seriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null)
  const volRef = useRef<ISeriesApi<'Histogram'> | null>(null)
  const priceLinesRef = useRef<any[]>([])

  const [scenario, setScenario] = useState<Scenario | null>(null)
  const [loading, setLoading] = useState(false)
  const [revealed, setRevealed] = useState(0)
  const [position, setPosition] = useState<Side | null>(null)
  const [entryIndex, setEntryIndex] = useState<number | null>(null)
  const [sl, setSl] = useState<number | null>(null)
  const [tp, setTp] = useState<number | null>(null)
  const [arming, setArming] = useState<'sl' | 'tp' | null>(null)
  const [finished, setFinished] = useState(false)

  // Build chart once scenario is available.
  useEffect(() => {
    if (!scenario) return
    if (!containerRef.current) return
    const chart = createChart(containerRef.current, {
      layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: '#94a3b8' },
      grid: { vertLines: { color: '#1e293b' }, horzLines: { color: '#1e293b' } },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderColor: '#334155' },
      timeScale: { borderColor: '#334155', timeVisible: true },
      width: containerRef.current.clientWidth,
      height: containerRef.current.clientHeight || 420,
    })
    const series = chart.addCandlestickSeries({
      upColor: '#22c55e',
      downColor: '#ef4444',
      borderUpColor: '#22c55e',
      borderDownColor: '#ef4444',
      wickUpColor: '#22c55e',
      wickDownColor: '#ef4444',
    })
    const vol = chart.addHistogramSeries({
      color: '#334155',
      priceFormat: { type: 'volume' },
      priceScaleId: '',
    })
    vol.priceScale().applyOptions({ scaleMargins: { top: 0.85, bottom: 0 } })
    chartRef.current = chart
    seriesRef.current = series
    volRef.current = vol

    const ro = new ResizeObserver(() => {
      if (containerRef.current) {
        chart.applyOptions({ width: containerRef.current.clientWidth, height: containerRef.current.clientHeight })
      }
    })
    ro.observe(containerRef.current)

    // Click on chart sets the armed level (SL or TP).
    chart.subscribeClick((param) => {
      if (!param.point || !seriesRef.current) return
      const price = seriesRef.current.coordinateToPrice(param.point.y)
      if (price == null || !isFinite(price)) return
      setArming((cur) => {
        if (cur === 'sl') { setSl(Number(price.toFixed(2))); return null }
        if (cur === 'tp') { setTp(Number(price.toFixed(2))); return null }
        return cur
      })
    })

    return () => { ro.disconnect(); chart.remove(); chartRef.current = null; seriesRef.current = null; volRef.current = null }
  }, [scenario])

  // Update chart data when scenario/revealed changes.
  useEffect(() => {
    const series = seriesRef.current
    const vol = volRef.current
    const chart = chartRef.current
    if (!series || !vol || !scenario) return
    const slice = scenario.history.slice(0, revealed)
    series.setData(slice.map((p) => ({
      time: (p.timestamp / 1000) as UTCTimestamp,
      open: p.open, high: p.high, low: p.low, close: p.close,
    })))
    vol.setData(slice.map((p) => ({
      time: (p.timestamp / 1000) as UTCTimestamp,
      value: p.volume,
      color: p.close >= p.open ? '#22c55e55' : '#ef444455',
    })))
    priceLinesRef.current.forEach((l) => series.removePriceLine(l))
    priceLinesRef.current = []
    if (position && entryIndex != null) {
      priceLinesRef.current.push(series.createPriceLine({ price: scenario.history[entryIndex].close, color: '#3b82f6', lineWidth: 2, lineStyle: LineStyle.Solid, axisLabelVisible: true, title: 'Entry' }))
    }
    if (sl != null) priceLinesRef.current.push(series.createPriceLine({ price: sl, color: '#ef4444', lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: 'SL' }))
    if (tp != null) priceLinesRef.current.push(series.createPriceLine({ price: tp, color: '#22c55e', lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: 'TP' }))
    chart?.timeScale().fitContent()
  }, [scenario, revealed, position, entryIndex, sl, tp])

  const loadScenario = useCallback(async () => {
    setLoading(true)
    try {
      const { data } = await api.get<Scenario>('/api/practice/random')
      setScenario(data)
      setRevealed(data.cutoff)
      setPosition(null); setEntryIndex(null); setSl(null); setTp(null); setArming(null); setFinished(false)
    } catch {
      toast({ type: 'error', title: 'Failed to load scenario' })
    } finally {
      setLoading(false)
    }
  }, [])

  const takePosition = (side: Side) => {
    if (position) return
    setPosition(side)
    setEntryIndex(revealed - 1)
  }

  const entryPrice = entryIndex != null && scenario ? scenario.history[entryIndex].close : null
  const currentIndex = Math.min(revealed - 1, (scenario?.history.length ?? 1) - 1)
  const currentPrice = scenario ? scenario.history[currentIndex]?.close : null
  const pnlPct = entryPrice && currentPrice
    ? ((currentPrice - entryPrice) / entryPrice) * 100 * (position === 'short' ? -1 : 1)
    : 0

  const rr = sl != null && tp != null && entryPrice
    ? Math.abs(tp - entryPrice) / Math.max(Math.abs(entryPrice - sl), 1e-6)
    : null

  const hitSl = sl != null && currentPrice != null && position
    ? (position === 'long' ? currentPrice <= sl : currentPrice >= sl)
    : false
  const hitTp = tp != null && currentPrice != null && position
    ? (position === 'long' ? currentPrice >= tp : currentPrice <= tp)
    : false

  const outcome = finished && entryPrice && currentPrice
    ? pnlPct > 0 ? 'win' : pnlPct < 0 ? 'loss' : 'flat'
    : null

  if (!scenario) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 p-8">
        <h2 className="text-2xl font-bold text-slate-100">Practice Trading</h2>
        <p className="max-w-md text-center text-sm text-slate-400">
          A random symbol and a random point in its history. Decide long or short,
          set stop loss and take profit by clicking the chart, then reveal bars one
          at a time. No real money.
        </p>
        <button onClick={loadScenario} disabled={loading}
          className="rounded-xl bg-primary-600 px-6 py-3 text-sm font-semibold text-white hover:bg-primary-500 disabled:opacity-50">
          {loading ? 'Loading…' : 'Start a round'}
        </button>
      </div>
    )
  }

  const atEnd = revealed >= scenario.history.length
  const canReveal = !atEnd && !finished

  return (
    <div className="flex h-full flex-col gap-3 p-3">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="font-mono text-xl font-bold text-slate-100">{scenario.symbol}</h2>
          <p className="text-xs text-slate-500">
            Bar {revealed} / {scenario.history.length} · {position ? position.toUpperCase() : 'flat'}
            {arming && <span className="ml-2 text-yellow-400">· click chart to set {arming.toUpperCase()}</span>}
          </p>
        </div>
        <button onClick={loadScenario} disabled={loading}
          className="rounded-lg border border-slate-700 bg-slate-900/60 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800">
          New round
        </button>
      </div>

      <div ref={containerRef} className="relative h-[clamp(320px,52vh,560px)] overflow-hidden rounded-2xl border border-slate-800/70 bg-slate-900/30" />

      {/* Position + levels */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {!position ? (
          <>
            <button onClick={() => takePosition('long')} className="rounded-xl bg-green-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-green-500">Go Long</button>
            <button onClick={() => takePosition('short')} className="rounded-xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-500">Go Short</button>
          </>
        ) : (
          <>
            <button onClick={() => setArming(arming === 'sl' ? null : 'sl')}
              className={cn('rounded-xl px-4 py-2.5 text-sm font-semibold', arming === 'sl' ? 'bg-red-600 text-white' : 'border border-red-500/40 bg-red-500/10 text-red-300')}>
              {sl != null ? `SL ${sl}` : 'Set SL'}
            </button>
            <button onClick={() => setArming(arming === 'tp' ? null : 'tp')}
              className={cn('rounded-xl px-4 py-2.5 text-sm font-semibold', arming === 'tp' ? 'bg-green-600 text-white' : 'border border-green-500/40 bg-green-500/10 text-green-300')}>
              {tp != null ? `TP ${tp}` : 'Set TP'}
            </button>
          </>
        )}
        {position && canReveal && (
          <>
            <button onClick={() => setRevealed((r) => Math.min(r + 1, scenario!.history.length))}
              className="rounded-xl bg-primary-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-primary-500">
              Next bar
            </button>
            <button onClick={() => setRevealed(scenario!.history.length)}
              className="rounded-xl border border-slate-700 bg-slate-900/60 px-4 py-2.5 text-sm font-medium text-slate-300 hover:bg-slate-800">
              Reveal all
            </button>
          </>
        )}
        {position && atEnd && !finished && (
          <button onClick={() => setFinished(true)} className="rounded-xl bg-yellow-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-yellow-500">
            End round
          </button>
        )}
      </div>

      {/* Stats */}
      {position && entryPrice != null && currentPrice != null && (
        <div className="rounded-xl border border-slate-800/70 bg-slate-900/40 p-4">
          <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
            <div>
              <p className="text-[10px] uppercase tracking-wider text-slate-500">Side</p>
              <p className={cn('font-mono font-bold', position === 'long' ? 'text-green-400' : 'text-red-400')}>{position.toUpperCase()}</p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wider text-slate-500">Entry</p>
              <p className="font-mono font-bold text-slate-100">{formatPrice(entryPrice, 'USD')}</p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wider text-slate-500">Now</p>
              <p className="font-mono font-bold text-slate-100">{formatPrice(currentPrice, 'USD')}</p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wider text-slate-500">P&L</p>
              <p className={cn('font-mono font-bold', pnlPct > 0 ? 'text-green-400' : pnlPct < 0 ? 'text-red-400' : 'text-slate-300')}>
                {pnlPct >= 0 ? '+' : ''}{pnlPct.toFixed(2)}%
              </p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wider text-slate-500">R:R</p>
              <p className="font-mono font-bold text-slate-100">{rr != null ? rr.toFixed(2) : '—'}</p>
            </div>
          </div>
          {(hitSl || hitTp) && (
            <p className={cn('mt-2 text-xs font-semibold', hitSl ? 'text-red-400' : 'text-green-400')}>
              {hitSl ? 'Stop loss hit' : 'Take profit hit'}
            </p>
          )}
          {finished && outcome && (
            <p className={cn('mt-3 text-center text-lg font-bold', outcome === 'win' ? 'text-green-400' : outcome === 'loss' ? 'text-red-400' : 'text-slate-300')}>
              {outcome === 'win' ? '✓ Win' : outcome === 'loss' ? '✗ Loss' : '— Flat'}
            </p>
          )}
        </div>
      )}
    </div>
  )
}

import { useState, useCallback, useEffect, useRef, useMemo } from 'react'
import {
  createChart,
  ColorType,
  CrosshairMode,
  LineStyle,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
  type SeriesMarker,
  type Time,
} from 'lightweight-charts'
import { api, marketApi } from '../../services/api'
import type { SymbolSearchResult } from '../../types'
import { DrawingRail } from '../Chart/DrawingRail'
import { TrendlineOverlay } from '../Chart/TrendlineOverlay'
import { VolumeProfile } from '../Chart/VolumeProfile'
import type { DrawingMode } from '../Chart/TrendlineToolbar'
import { createTrendline, type Trendline } from '../Chart/trendlines'
import { hitTestTrendline } from '../Chart/trendlineProjection'
import { tradeSounds, isMuted, setMuted } from '../../utils/tradeSounds'
import { useDrawingStore } from '../../stores/drawings'

const NO_LINES: Trendline[] = []
import { cn } from '../../utils/helpers'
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
  interval: string
  history: PricePoint[]
  cutoff: number
}

type Side = 'long' | 'short'

interface OpenPosition {
  side: Side
  qty: number
  entry: number
  entryIndex: number
  entryTime: number
  sl: number | null
  tp: number | null
}

interface ClosedTrade {
  id: string
  symbol: string
  interval: string
  side: Side
  qty: number
  entry: number
  exit: number
  entryTime: number
  exitTime: number
  pnl: number
  r: number | null
  reason: 'manual' | 'sl' | 'tp' | 'end'
}

const TIMEFRAMES: { label: string; value: string }[] = [
  { label: '5m', value: '5m' },
  { label: '15m', value: '15m' },
  { label: '1h', value: '1h' },
  { label: '1D', value: '1d' },
  { label: '1W', value: '1wk' },
]
const SPEEDS = [1, 2, 4, 8, 16]
const RR_OPTIONS = [1, 1.5, 2, 3]
const START_BALANCE = 10_000
const LS_BALANCE = 'practice.balance'
const LS_JOURNAL = 'practice.journal'

const C = {
  bg: '#08090b',
  grid: '#15171c',
  text: '#8b919e',
  up: '#26a69a',
  down: '#ef5350',
  blue: '#3b82f6',
}

function readLS<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key)
    return v ? (JSON.parse(v) as T) : fallback
  } catch {
    return fallback
  }
}
function writeLS(key: string, v: unknown) {
  try { localStorage.setItem(key, JSON.stringify(v)) } catch { /* ignore */ }
}

const usd = (n: number, sign = false) => {
  const s = Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  if (!sign) return `$${s}`
  return `${n >= 0 ? '+' : '−'}$${s}`
}
const usd0 = (n: number) =>
  `${n >= 0 ? '+' : '−'}$${Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: 0 })}`

function priceDecimals(p: number) {
  if (p < 2) return 4
  if (p < 100) return 3
  return 2
}
function fmtP(p: number) {
  const d = priceDecimals(p)
  return p.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })
}
function qtyStep(price: number) {
  if (price >= 20000) return 0.01
  if (price >= 1000) return 0.1
  if (price >= 50) return 1
  if (price >= 2) return 10
  return 1000
}
function defaultQty(price: number) {
  // ~ $10k notional, rounded to the step
  const step = qtyStep(price)
  return Math.max(step, Math.round(10_000 / price / step) * step)
}
const roundTo = (v: number, step: number) => Number((Math.round(v / step) * step).toFixed(6))

function avgRange(h: PricePoint[], end: number, n = 14) {
  const s = h.slice(Math.max(0, end - n), end)
  if (!s.length) return 0
  return s.reduce((a, p) => a + (p.high - p.low), 0) / s.length
}

/* ------------------------------------------------------------------ */
/* Icons                                                              */
/* ------------------------------------------------------------------ */
const I = {
  play: <path d="M7 4.5v15l12-7.5z" fill="currentColor" />,
  pause: <path d="M7 4h4v16H7zM13 4h4v16h-4z" fill="currentColor" />,
  stepF: <path d="M5 4.5v15l10-7.5zM17 4h2.5v16H17z" fill="currentColor" />,
  stepB: <path d="M19 4.5v15L9 12zM4.5 4H7v16H4.5z" fill="currentColor" />,
  cross: <path d="M12 3v18M3 12h18" stroke="currentColor" strokeWidth="1.6" fill="none" />,
  shuffle: <path d="M4 7h3.5c2 0 3 1 4.5 3.5S14.5 17 16.5 17H20m0 0-2.5-2.5M20 17l-2.5 2.5M4 17h3.5c1 0 1.8-.3 2.5-1M20 7h-3.5c-1 0-1.8.3-2.5 1M20 7l-2.5-2.5M20 7l-2.5 2.5" stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />,
  search: <path d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm9 16-4-4" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" />,
  trash: <path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13" stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinejoin="round" />,
  chart: <path d="M4 19h16M6 15l4-5 3 3 5-7" stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />,
  up: <path d="M5 15l7-7 7 7" stroke="currentColor" strokeWidth="2.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />,
  down: <path d="M5 9l7 7 7-7" stroke="currentColor" strokeWidth="2.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />,
  long: <path d="M4 18h16M4 6h16M8 12h8M8 6v12" stroke="currentColor" strokeWidth="1.6" fill="none" />,
  short: <path d="M4 18h16M4 6h16M8 12h8M8 6v12" stroke="currentColor" strokeWidth="1.6" fill="none" transform="scale(1,-1) translate(0,-24)" />,
  fit: <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" stroke="currentColor" strokeWidth="1.6" fill="none" />,
  reset: <path d="M4 12a8 8 0 1 0 2.5-5.8M4 4v4h4" stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinecap="round" />,
}
function Icon({ d, className }: { d: JSX.Element; className?: string }) {
  return <svg viewBox="0 0 24 24" className={cn('h-4 w-4', className)}>{d}</svg>
}

/* ------------------------------------------------------------------ */

export function PracticeTrading() {
  const containerRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const seriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null)
  const volRef = useRef<ISeriesApi<'Histogram'> | null>(null)
  const lineRefs = useRef<any[]>([])

  const [scenario, setScenario] = useState<Scenario | null>(null)
  const [loading, setLoading] = useState(false)
  const [revealed, setRevealed] = useState(0)
  const [interval, setIntervalTf] = useState('1d')

  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(4)
  const [rr, setRr] = useState(2)
  const [qty, setQty] = useState(1)

  const [pos, setPos] = useState<OpenPosition | null>(null)
  const [roundTrades, setRoundTrades] = useState<ClosedTrade[]>([])
  const [journal, setJournal] = useState<ClosedTrade[]>(() => readLS(LS_JOURNAL, []))
  const [balance, setBalance] = useState<number>(() => readLS(LS_BALANCE, START_BALANCE))
  const [showAnalytics, setShowAnalytics] = useState(false)
  const [muted, setMutedState] = useState(isMuted)
  const toggleMute = () => { setMuted(!muted); setMutedState(!muted) }
  const [arming, setArming] = useState<'sl' | 'tp' | null>(null)

  // overlay geometry, recomputed every frame
  const [geo, setGeo] = useState<{
    w: number; h: number; scaleW: number
    entryX: number | null; entryY: number | null; slY: number | null; tpY: number | null
  } | null>(null)
  const [drag, setDrag] = useState<'sl' | 'tp' | null>(null)
  const [autoScale, setAutoScale] = useState(true)
  const [livePrice, setLivePrice] = useState<number | null>(null)
  const [drawMode, setDrawMode] = useState<DrawingMode>('none')
  const [drawPreview, setDrawPreview] = useState<{ start: { time: number; price: number }; end: { time: number; price: number } } | null>(null)
  const [selectedLineId, setSelectedLineId] = useState<string | null>(null)
  const undoStack = useRef<Trendline[][]>([])
  const selectedLineIdRef = useRef(selectedLineId); selectedLineIdRef.current = selectedLineId
  const drawStart = useRef<{ time: number; price: number } | null>(null)
  const linesKey = scenario ? `practice:${scenario.symbol}` : ''
  const lines = useDrawingStore((st) => (linesKey ? st.bySymbol[linesKey] : undefined)) ?? NO_LINES
  const setStoreLines = useDrawingStore((st) => st.setLines)
  const linesRef = useRef(lines); linesRef.current = lines
  const drawModeRef = useRef(drawMode); drawModeRef.current = drawMode
  const onDrawingModeChangeRef = useRef((m: DrawingMode) => setDrawMode(m))
  onDrawingModeChangeRef.current = (m: DrawingMode) => setDrawMode(m)
  useEffect(() => { drawStart.current = null; setDrawPreview(null) }, [drawMode])

  const saveUndo = useCallback((currentLines: Trendline[]) => {
    undoStack.current = [...undoStack.current.slice(-19), currentLines]
  }, [])

  useEffect(() => writeLS(LS_BALANCE, balance), [balance])
  useEffect(() => writeLS(LS_JOURNAL, journal), [journal])

  const scenarioRef = useRef(scenario); scenarioRef.current = scenario
  const history = scenario?.history ?? []
  const curIdx = Math.max(0, Math.min(revealed - 1, history.length - 1))
  const bar = history[curIdx]
  const price = livePrice ?? bar?.close ?? 0
  const atEnd = scenario ? revealed >= history.length : false
  const intraday = interval !== '1d' && interval !== '1wk'

  /* ---------------- loading ---------------- */
  const load = useCallback(async (opts: { symbol?: string; interval?: string; at?: number } = {}) => {
    setLoading(true)
    setPlaying(false)
    try {
      const params: Record<string, string | number> = { interval: opts.interval ?? interval }
      if (opts.symbol) params.symbol = opts.symbol
      if (opts.at) params.at = opts.at
      const { data } = await api.get<Scenario>('/api/practice/random', { params })
      if (!data.history.length) {
        toast({ type: 'error', title: `No ${params.interval} data for ${data.symbol}` })
        return
      }
      setScenario(data)
      setRevealed(Math.max(1, data.cutoff))
      if (!opts.at) {
        setRoundTrades([])
        const p = data.history[Math.max(0, data.cutoff - 1)].close
        setQty(defaultQty(p))
      }
    } catch {
      toast({ type: 'error', title: 'Failed to load scenario' })
    } finally {
      setLoading(false)
    }
  }, [interval])

  // Start a random replay right away, no intro screen.
  const autoLoaded = useRef(false)
  useEffect(() => {
    if (autoLoaded.current) return
    autoLoaded.current = true
    load()
  }, [load])

  const changeTf = (tf: string) => {
    if (tf === interval) return
    if (pos) closePosition(price, 'manual')
    setIntervalTf(tf)
    if (!scenario) return
    load({ symbol: scenario.symbol, interval: tf, at: bar?.timestamp })
  }

  const newRound = (symbol?: string) => {
    if (pos) closePosition(price, 'manual')
    load({ symbol })
  }

  /* ---------------- chart lifecycle ---------------- */
  const hasScenario = !!scenario
  useEffect(() => {
    if (!hasScenario || !containerRef.current) return
    const el = containerRef.current
    const chart = createChart(el, {
      layout: {
        background: { type: ColorType.Solid, color: C.bg },
        textColor: C.text,
        fontFamily: 'Inter, ui-sans-serif, system-ui',
        fontSize: 11,
      },
      grid: {
        vertLines: { color: C.grid, style: LineStyle.Dotted },
        horzLines: { color: C.grid, style: LineStyle.Dotted },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: '#4b5263', style: LineStyle.Dashed, labelBackgroundColor: '#1f232b' },
        horzLine: { color: '#4b5263', style: LineStyle.Dashed, labelBackgroundColor: '#1f232b' },
      },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.08, bottom: 0.2 } },
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: true },
      handleScale: { axisPressedMouseMove: { time: true, price: true }, mouseWheel: true, pinch: true },
      timeScale: { borderVisible: false, rightOffset: 24, barSpacing: 9, timeVisible: true },
      width: el.clientWidth,
      height: el.clientHeight,
    })
    const series = chart.addCandlestickSeries({
      upColor: C.up, downColor: C.down,
      borderUpColor: C.up, borderDownColor: C.down,
      wickUpColor: C.up, wickDownColor: C.down,
      priceLineStyle: LineStyle.Dotted,
    })
    const vol = chart.addHistogramSeries({ priceFormat: { type: 'volume' }, priceScaleId: 'vol', lastValueVisible: false, priceLineVisible: false })
    chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } })
    chartRef.current = chart
    seriesRef.current = series
    volRef.current = vol

    const ro = new ResizeObserver(() => chart.applyOptions({ width: el.clientWidth, height: el.clientHeight }))
    ro.observe(el)

    let startY: number | null = null
    const pd = (e: PointerEvent) => { startY = e.clientY }
    const pm = (e: PointerEvent) => {
      if (startY == null || !e.buttons) return
      if (Math.abs(e.clientY - startY) > 3 && chart.priceScale('right').options().autoScale) {
        chart.priceScale('right').applyOptions({ autoScale: false })
        setAutoScale(false)
      }
    }
    const pu = () => { startY = null }
    el.addEventListener('pointerdown', pd, true)
    window.addEventListener('pointermove', pm)
    window.addEventListener('pointerup', pu)
    return () => {
      el.removeEventListener('pointerdown', pd, true)
      window.removeEventListener('pointermove', pm)
      window.removeEventListener('pointerup', pu)
      ro.disconnect(); chart.remove()
      chartRef.current = null; seriesRef.current = null; volRef.current = null; lineRefs.current = []
    }
  }, [hasScenario])

  // full data reset on new scenario
  useEffect(() => {
    const s = seriesRef.current, v = volRef.current, chart = chartRef.current
    if (!s || !v || !scenario || !chart) return
    chart.applyOptions({ timeScale: { timeVisible: intraday, secondsVisible: false } })
    const slice = scenario.history.slice(0, revealed)
    s.setData(slice.map(toCandle))
    v.setData(slice.map(toVol))
    const n = slice.length
    chart.timeScale().setVisibleLogicalRange({ from: n - 120, to: n + 24 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scenario])

  // incremental reveal / step back
  const prevRevealed = useRef(0)
  useEffect(() => {
    const s = seriesRef.current, v = volRef.current
    if (!s || !v || !scenario) return
    if (revealed === prevRevealed.current + 1) {
      const p = scenario.history[revealed - 1]
      s.update(toCandle(p)); v.update(toVol(p))
    } else if (revealed !== prevRevealed.current) {
      const slice = scenario.history.slice(0, revealed)
      s.setData(slice.map(toCandle)); v.setData(slice.map(toVol))
    }
    prevRevealed.current = revealed
  }, [revealed, scenario])

  // markers: entries and exits of this round
  useEffect(() => {
    const s = seriesRef.current
    if (!s || !scenario) return
    const lastT = scenario.history[curIdx]?.timestamp ?? 0
    const m: SeriesMarker<Time>[] = []
    const visible = (t: number) => t <= lastT
    for (const t of roundTrades.filter((x) => x.symbol === scenario.symbol && x.interval === scenario.interval)) {
      if (visible(t.entryTime)) m.push({ time: (t.entryTime / 1000) as UTCTimestamp, position: t.side === 'long' ? 'belowBar' : 'aboveBar', shape: t.side === 'long' ? 'arrowUp' : 'arrowDown', color: t.side === 'long' ? C.up : C.down })
      if (visible(t.exitTime)) m.push({ time: (t.exitTime / 1000) as UTCTimestamp, position: 'aboveBar', shape: 'circle', color: t.pnl >= 0 ? C.up : C.down, text: usd0(t.pnl), size: 0.6 })
    }
    if (pos && visible(pos.entryTime)) m.push({ time: (pos.entryTime / 1000) as UTCTimestamp, position: pos.side === 'long' ? 'belowBar' : 'aboveBar', shape: pos.side === 'long' ? 'arrowUp' : 'arrowDown', color: pos.side === 'long' ? C.up : C.down })
    m.sort((a, b) => (a.time as number) - (b.time as number))
    s.setMarkers(m)
  }, [roundTrades, pos, scenario, curIdx])

  // entry/SL/TP price lines (axis labels + dashed lines across chart)
  useEffect(() => {
    const s = seriesRef.current
    if (!s) return
    lineRefs.current.forEach((l) => s.removePriceLine(l))
    lineRefs.current = []
    if (!pos) return
    lineRefs.current.push(s.createPriceLine({ price: pos.entry, color: '#9aa3b2', lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false, title: '' }))
    if (pos.sl != null) lineRefs.current.push(s.createPriceLine({ price: pos.sl, color: C.down, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false, title: '' }))
    if (pos.tp != null) lineRefs.current.push(s.createPriceLine({ price: pos.tp, color: C.up, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false, title: '' }))
  }, [pos])

  // overlay geometry loop
  const posRef = useRef(pos); posRef.current = pos
  useEffect(() => {
    if (!hasScenario) return
    let raf = 0
    let last = ''
    const tick = () => {
      const chart = chartRef.current, s = seriesRef.current, el = containerRef.current
      if (chart && s && el) {
        const p = posRef.current
        const scaleW = chart.priceScale('right').width()
        const g = {
          w: el.clientWidth, h: el.clientHeight, scaleW,
          entryX: p ? chart.timeScale().timeToCoordinate((p.entryTime / 1000) as UTCTimestamp) : null,
          entryY: p ? s.priceToCoordinate(p.entry) : null,
          slY: p?.sl != null ? s.priceToCoordinate(p.sl) : null,
          tpY: p?.tp != null ? s.priceToCoordinate(p.tp) : null,
        }
        const key = JSON.stringify(g)
        if (key !== last) { last = key; setGeo(g) }
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [hasScenario])

  /* ---------------- trading ---------------- */
  const pnlAt = (p: OpenPosition, px: number) => (px - p.entry) * p.qty * (p.side === 'long' ? 1 : -1)
  const openPnl = pos ? pnlAt(pos, price) : 0

  const closePosition = useCallback((exitPx: number, reason: ClosedTrade['reason'], p: OpenPosition | null = posRef.current) => {
    if (!p || !scenario) return
    const pnl = pnlAt(p, exitPx)
    const risk = p.sl != null ? Math.abs(p.entry - p.sl) * p.qty : null
    const t: ClosedTrade = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      symbol: scenario.symbol, interval: scenario.interval, side: p.side, qty: p.qty,
      entry: p.entry, exit: exitPx, entryTime: p.entryTime,
      exitTime: scenario.history[Math.max(0, Math.min(revealedRef.current - 1, scenario.history.length - 1))].timestamp,
      pnl, r: risk ? pnl / risk : null, reason,
    }
    setBalance((b) => b + pnl)
    setRoundTrades((r) => [...r, t])
    setJournal((j) => [t, ...j].slice(0, 500))
    setPos(null)
    setArming(null)
    if (reason === 'sl') tradeSounds.stopLoss()
    if (reason === 'tp') tradeSounds.takeProfit()
    if (reason === 'sl') toast({ type: 'error', title: `Stop loss hit · ${usd(pnl, true)}` })
    if (reason === 'tp') toast({ type: 'success', title: `Take profit hit · ${usd(pnl, true)}` })
  }, [scenario])

  const revealedRef = useRef(revealed); revealedRef.current = revealed

  const open = (side: Side) => {
    if (!scenario || pos || !bar) return
    const atr = avgRange(history, revealed) || price * 0.01
    const dir = side === 'long' ? 1 : -1
    const sl = Number((price - dir * atr).toFixed(priceDecimals(price)))
    const tp = Number((price + dir * atr * rr).toFixed(priceDecimals(price)))
    setPos({ side, qty, entry: price, entryIndex: curIdx, entryTime: bar.timestamp, sl, tp })
    tradeSounds[side]()
  }

  // SL/TP check on every newly revealed bar
  useEffect(() => {
    const p = posRef.current
    if (!p || !scenario) return
    const b = scenario.history[revealed - 1]
    if (!b || b.timestamp <= p.entryTime) return
    const long = p.side === 'long'
    const slHit = p.sl != null && (long ? b.low <= p.sl : b.high >= p.sl)
    const tpHit = p.tp != null && (long ? b.high >= p.tp : b.low <= p.tp)
    // If both inside one bar, assume worst case (stop first).
    if (slHit) closePosition(p.sl!, 'sl', p)
    else if (tpHit) closePosition(p.tp!, 'tp', p)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealed])

  /* ---------------- replay controls ---------------- */
  const step = useCallback(() => {
    setRevealed((r) => (scenario && r < scenario.history.length ? r + 1 : r))
  }, [scenario])
  const stepBack = () => {
    if (pos) return
    setRevealed((r) => Math.max(1, r - 1))
  }

  // Smooth playback: the next candle "forms" tick by tick (open -> low/high -> close)
  // before it is committed, like a live market.
  useEffect(() => {
    if (!playing || !scenario) return
    const dur = Math.max(60, 1000 / speed)
    let raf = 0
    let start = performance.now()
    let idx = revealedRef.current
    let partial = false
    const frame = (now: number) => {
      const s = seriesRef.current, v = volRef.current
      const b = scenario.history[idx]
      if (!b || !s || !v) { setPlaying(false); return }
      const f = Math.min(1, (now - start) / dur)
      if (f >= 1) {
        setLivePrice(null)
        setRevealed(idx + 1)
        idx += 1
        start = now
        partial = false
        if (idx >= scenario.history.length) { setPlaying(false); return }
      } else {
        partial = true
        const c = formingCandle(b, f)
        s.update(c)
        v.update({ time: c.time, value: b.volume * f, color: c.close >= c.open ? 'rgba(38,166,154,0.35)' : 'rgba(239,83,80,0.35)' })
        setLivePrice(c.close)
      }
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => {
      cancelAnimationFrame(raf)
      // Pausing mid-candle completes that candle (never step back).
      if (scenarioRef.current === scenario && partial && idx < scenario.history.length) {
        setRevealed(idx + 1)
      }
      setLivePrice(null)
    }
  }, [playing, speed, scenario])
  useEffect(() => { if (atEnd) setPlaying(false) }, [atEnd])

  // hold Space to play, arrows to step, B/S to trade
  useEffect(() => {
    const isTyping = (e: KeyboardEvent) => (e.target as HTMLElement)?.tagName === 'INPUT'
    const down = (e: KeyboardEvent) => {
      if (isTyping(e) || !scenario) return
      if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) setPlaying(true) }
      else if (e.key === 'ArrowRight') { e.preventDefault(); step() }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); stepBack() }
      else if (e.key === 'Escape') { setArming(null); setDrawMode('none'); setSelectedLineId(null) }
      else if ((e.key === 'z' || e.key === 'Z') && (e.ctrlKey || e.metaKey)) {
        e.preventDefault()
        if (undoStack.current.length && linesKey) {
          const prev = undoStack.current[undoStack.current.length - 1]
          undoStack.current = undoStack.current.slice(0, -1)
          setStoreLines(linesKey, prev)
          setSelectedLineId(null)
        }
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedLineIdRef.current && linesKey) {
        e.preventDefault()
        saveUndo(linesRef.current)
        setStoreLines(linesKey, linesRef.current.filter((l) => l.id !== selectedLineIdRef.current))
        setSelectedLineId(null)
      }
    }
    const up = (e: KeyboardEvent) => {
      if (isTyping(e)) return
      if (e.code === 'Space') { e.preventDefault(); setPlaying(false) }
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up) }
  })

  // click chart to place SL/TP when armed
  const armingRef = useRef(arming); armingRef.current = arming
  useEffect(() => {
    const chart = chartRef.current
    if (!chart) return
    const h = (param: { point?: { x: number; y: number }; time?: unknown }) => {
      const a = armingRef.current, s = seriesRef.current
      const dm = drawModeRef.current
      if (!a && dm === 'none' && param.point && s && linesKey) {
        // click-to-select: hit test all lines
        const el = containerRef.current
        const w = el?.clientWidth ?? 0, ht = el?.clientHeight ?? 0
        // standard lines via projection
        let hitId = hitTestTrendline(linesRef.current, chart, s, param.point, w, ht, 12)
        // special modes not handled by projection
        if (!hitId) {
          for (const line of linesRef.current) {
            if (!line.visible) continue
            if (line.mode === 'poc' || line.mode === 'horizontal') {
              const y = s.priceToCoordinate(line.price1)
              if (y != null && Math.abs(y - param.point.y) <= 10) { hitId = line.id; break }
            } else if (line.mode === 'vertical') {
              const x = chart.timeScale().timeToCoordinate(line.time1 as any)
              if (x != null && Math.abs(x - param.point.x) <= 10) { hitId = line.id; break }
            }
            // fibonacci: check each fib level y
            if (line.mode === 'fibonacci') {
              const range = line.price1 - line.price2
              for (const lv of [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1.0]) {
                const y = s.priceToCoordinate(line.price2 + range * lv)
                if (y != null && Math.abs(y - param.point.y) <= 8) { hitId = line.id; break }
              }
              if (hitId) break
            }
          }
        }
        setSelectedLineId(hitId ?? null)
        return
      }
      if (!a && dm !== 'none' && param.point && s && linesKey) {
        const save = (l: Trendline[]) => { setStoreLines(linesKey, l); setSelectedLineId(null) }
        if (dm === 'erase') {
          const el = containerRef.current
          const id = hitTestTrendline(linesRef.current, chart, s, param.point, el?.clientWidth ?? 0, el?.clientHeight ?? 0, 12)
          if (id) { saveUndo(linesRef.current); save(linesRef.current.filter((l) => l.id !== id)) }
          return
        }
        const px = s.coordinateToPrice(param.point.y)
        const t = param.time != null ? Number(param.time) : Number(chart.timeScale().coordinateToTime(param.point.x))
        if (px == null || !isFinite(t)) return
        if (dm === 'horizontal' || dm === 'vertical' || dm === 'poc') {
          saveUndo(linesRef.current)
          save([...linesRef.current, createTrendline(dm, px as number, px as number, t, t)])
          setDrawPreview(null)
          onDrawingModeChangeRef.current?.('none')
        } else if (!drawStart.current) {
          drawStart.current = { time: t, price: px as number }
        } else {
          const st = drawStart.current
          saveUndo(linesRef.current)
          save([...linesRef.current, createTrendline(dm, st.price, px as number, st.time, t)])
          drawStart.current = null
          setDrawPreview(null)
          onDrawingModeChangeRef.current?.('none')
        }
        return
      }
      if (!a || !param.point || !s) return
      const px = s.coordinateToPrice(param.point.y)
      if (px == null) return
      setLevel(a, px as number)
      setArming(null)
    }
    chart.subscribeClick(h)
    return () => chart.unsubscribeClick(h)
  })

  // Ghost / rubber-band preview while placing second point
  useEffect(() => {
    const chart = chartRef.current
    if (!chart) return
    const h = (param: { point?: { x: number; y: number }; time?: unknown }) => {
      const dm = drawModeRef.current
      if (dm === 'none' || dm === 'erase' || dm === 'horizontal' || dm === 'vertical' || dm === 'poc') return
      const st = drawStart.current
      if (!st || !param.point || param.time == null) return
      const s = seriesRef.current
      if (!s) return
      const price = s.coordinateToPrice(param.point.y)
      if (price == null) return
      setDrawPreview({ start: st, end: { time: Number(param.time), price } })
    }
    chart.subscribeCrosshairMove(h)
    return () => chart.unsubscribeCrosshairMove(h)
  })

  const setLevel = (which: 'sl' | 'tp', px: number) => {
    setPos((p) => {
      if (!p) return p
      const v = Number(px.toFixed(priceDecimals(px)))
      const long = p.side === 'long'
      // keep levels on the correct side of entry
      if (which === 'sl' && (long ? v >= p.entry : v <= p.entry)) return p
      if (which === 'tp' && (long ? v <= p.entry : v >= p.entry)) return p
      return { ...p, [which]: v }
    })
  }

  // drag SL/TP chips
  useEffect(() => {
    if (!drag) return
    const move = (e: PointerEvent) => {
      const el = containerRef.current, s = seriesRef.current
      if (!el || !s) return
      const y = e.clientY - el.getBoundingClientRect().top
      const px = s.coordinateToPrice(y)
      if (px != null) setLevel(drag, px as number)
    }
    const up = () => setDrag(null)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
  }, [drag])

  const fit = () => {
    const chart = chartRef.current
    if (!chart) return
    chart.timeScale().setVisibleLogicalRange({ from: revealed - 120, to: revealed + 24 })
    chart.priceScale('right').applyOptions({ autoScale: true })
    setAutoScale(true)
  }
  const toggleAuto = () => {
    const next = !autoScale
    chartRef.current?.priceScale('right').applyOptions({ autoScale: next })
    setAutoScale(next)
  }

  /* ---------------- derived stats ---------------- */
  const stats = useMemo(() => {
    const n = journal.length
    const wins = journal.filter((t) => t.pnl > 0)
    const losses = journal.filter((t) => t.pnl < 0)
    const net = journal.reduce((a, t) => a + t.pnl, 0)
    const grossW = wins.reduce((a, t) => a + t.pnl, 0)
    const grossL = Math.abs(losses.reduce((a, t) => a + t.pnl, 0))
    const rs = journal.filter((t) => t.r != null).map((t) => t.r!)
    return {
      n, net,
      winRate: n ? (wins.length / n) * 100 : 0,
      pf: grossL ? grossW / grossL : wins.length ? Infinity : 0,
      avgR: rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null,
      best: journal.reduce((m, t) => Math.max(m, t.pnl), 0),
      worst: journal.reduce((m, t) => Math.min(m, t.pnl), 0),
    }
  }, [journal])

  const resetAccount = () => {
    if (!confirm('Reset balance to $10,000 and clear the trade journal?')) return
    setBalance(START_BALANCE); setJournal([]); setRoundTrades([])
  }

  /* ================================================================== */
  /* Render                                                             */
  /* ================================================================== */

  if (!scenario) {
    return (
      <div className="flex h-[calc(100vh-6.5rem)] items-center justify-center bg-[#08090b]">
        {loading
          ? <span className="h-5 w-5 animate-spin rounded-full border-2 border-slate-700 border-t-white" />
          : <button onClick={() => load()} className="rounded-lg bg-white/10 px-4 py-2 text-sm text-white hover:bg-white/15">Retry</button>}
      </div>
    )
  }

  const pnlSinceStart = balance - START_BALANCE
  const dateLabel = bar
    ? new Date(bar.timestamp).toLocaleString('en-US', intraday
      ? { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }
      : { month: 'short', day: 'numeric', year: 'numeric' })
    : ''
  const progress = history.length ? (revealed / history.length) * 100 : 0

  const chipBase = 'pointer-events-auto absolute right-[calc(var(--sw)+6px)] flex -translate-y-1/2 items-center rounded px-2 py-[3px] font-mono text-[11px] font-semibold shadow-lg select-none whitespace-nowrap'

  return (
    <div className="flex h-[calc(100vh-6.5rem)] min-h-[300px] flex-col bg-[#08090b] text-slate-200">
      {/* ---------------- top toolbar ---------------- */}
      <div className="flex h-11 shrink-0 items-center gap-1 overflow-x-auto border-b border-white/[0.06] px-2 scrollbar-none">
        <div className="flex shrink-0 items-center gap-1">
          <SymbolSearch current={scenario.symbol} onPick={(sym) => newRound(sym)} />
        </div>

        <Divider />
        <div className="flex shrink-0 items-center">
          {TIMEFRAMES.map((t) => (
            <button key={t.value} onClick={() => changeTf(t.value)} disabled={loading}
              className={cn('h-8 rounded-md px-2 text-[13px] font-medium transition',
                interval === t.value ? 'bg-white/10 text-white' : 'text-slate-400 hover:bg-white/[0.05] hover:text-white')}>
              {t.label}
            </button>
          ))}
        </div>
        <Divider />
        <ToolbarBtn onClick={() => newRound()} title="New random replay" className="shrink-0">
          <Icon d={I.shuffle} /> <span className="hidden sm:inline">Random</span>
        </ToolbarBtn>

        <div className="ml-auto flex shrink-0 items-center gap-1">
          {loading && <span className="mr-2 h-3 w-3 animate-spin rounded-full border-2 border-slate-600 border-t-white" />}
          <ToolbarBtn onClick={fit} title="Reset view"><Icon d={I.fit} /></ToolbarBtn>
          <ToolbarBtn onClick={resetAccount} title="Reset account"><Icon d={I.reset} /></ToolbarBtn>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        {/* ---------------- left tool rail ---------------- */}
        <DrawingRail
          mode={drawMode}
          onModeChange={(m) => { setDrawMode(m); setArming(null) }}
          onClear={() => linesKey && setStoreLines(linesKey, [])}
          lineCount={lines.length}
        >
          <RailBtn active={arming === 'tp'} disabled={!pos} onClick={() => { setDrawMode('none'); setArming(arming === 'tp' ? null : 'tp') }} title="Place take profit">
            <span className="text-[10px] font-bold text-emerald-400">TP</span>
          </RailBtn>
          <RailBtn active={arming === 'sl'} disabled={!pos} onClick={() => { setDrawMode('none'); setArming(arming === 'sl' ? null : 'sl') }} title="Place stop loss">
            <span className="text-[10px] font-bold text-red-400">SL</span>
          </RailBtn>
          <RailBtn disabled={!pos || (pos.sl == null && pos.tp == null)} onClick={() => setPos((p) => p && { ...p, sl: null, tp: null })} title="Remove SL/TP">
            <span className="text-[9px] font-bold text-slate-400">✕SL</span>
          </RailBtn>
        </DrawingRail>

        {/* ---------------- chart ---------------- */}
        <div className="relative min-w-0 flex-1">
          <div ref={containerRef} className={cn('absolute inset-0', (arming || drawMode !== 'none') && 'cursor-crosshair')} />
          {geo && (
            <>
              <VolumeProfile
                candles={history.slice(0, revealed)}
                chart={chartRef.current}
                series={seriesRef.current}
                width={geo.w}
                height={geo.h}
              />
              <TrendlineOverlay
                chart={chartRef.current}
                series={seriesRef.current}
                lines={lines}
                width={geo.w}
                height={geo.h}
                selectedId={selectedLineId}
                preview={drawPreview && drawMode !== 'none' && drawMode !== 'erase' && drawMode !== 'horizontal' && drawMode !== 'vertical' && drawMode !== 'poc'
                  ? { mode: drawMode, start: drawPreview.start, end: drawPreview.end }
                  : null}
              />
            </>
          )}

          {/* legend */}
          <div className="pointer-events-none absolute left-3 top-2.5 z-10 space-y-1">
            <div className="flex items-center gap-2 text-[15px] text-slate-100">
              <span className="grid h-5 w-5 place-items-center rounded-full bg-gradient-to-br from-amber-300 to-amber-600 text-[9px] font-bold text-black">
                {scenario.symbol[0]}
              </span>
              <span className="font-medium">{scenario.symbol}</span>
              <span className="text-slate-500">·</span>
              <span className="text-slate-400">{TIMEFRAMES.find((t) => t.value === interval)?.label}</span>
              <span className="text-slate-500">·</span>
              <span className="text-slate-400">Replay</span>
            </div>
            {bar && (
              <div className="flex gap-2.5 font-mono text-[11px]">
                {(['open', 'high', 'low', 'close'] as const).map((k) => (
                  <span key={k} className="text-slate-500">
                    {k[0].toUpperCase()}{' '}
                    <span className={bar.close >= bar.open ? 'text-emerald-400' : 'text-red-400'}>{fmtP(bar[k])}</span>
                  </span>
                ))}
              </div>
            )}
            <div className="text-[11px] text-slate-500">{dateLabel}</div>
          </div>

          {/* replay progress pill */}
          <div className="pointer-events-none absolute right-[calc(var(--sw,60px)+12px)] top-2.5 z-10 flex items-center gap-2 rounded-lg border border-white/[0.06] bg-black/60 px-3 py-1.5 text-[11px] backdrop-blur"
            style={{ ['--sw' as any]: `${geo?.scaleW ?? 60}px` }}>
            <span className="font-semibold text-emerald-400">{progress.toFixed(0)}%</span>
            <span className="text-slate-500">replayed</span>
            <span className="relative h-1 w-16 overflow-hidden rounded-full bg-white/10">
              <span className="absolute inset-y-0 left-0 rounded-full bg-emerald-400" style={{ width: `${progress}%` }} />
            </span>
          </div>

          {arming && (
            <div className="pointer-events-none absolute left-1/2 top-3 z-10 -translate-x-1/2 rounded-md bg-amber-500/90 px-3 py-1 text-xs font-medium text-black">
              Click the chart to place {arming === 'sl' ? 'stop loss' : 'take profit'} · Esc to cancel
            </div>
          )}

          <button onClick={toggleAuto} title="Auto-fit price scale (drag the chart up/down to move freely)"
            className={cn('absolute bottom-1.5 z-20 rounded px-1.5 py-0.5 text-[10px] font-semibold transition',
              autoScale ? 'bg-blue-500/20 text-blue-400' : 'bg-white/[0.06] text-slate-400 hover:text-white')}
            style={{ right: Math.max(4, (geo?.scaleW ?? 60) / 2 - 14) }}>
            AUTO
          </button>

          {/* watermark */}
          <div className="pointer-events-none absolute bottom-12 left-4 z-0 select-none text-2xl font-black tracking-tight text-white/[0.06]">
            {scenario.symbol}
          </div>

          {/* position overlay */}
          {pos && geo && geo.entryY != null && (
            <PositionOverlay pos={pos} geo={geo} price={price} openPnl={openPnl}
              chipBase={chipBase}
              onDrag={(w) => setDrag(w)}
              onClose={() => closePosition(price, 'manual')} />
          )}
        </div>

        {/* ---------------- analytics drawer ---------------- */}
        {showAnalytics && (
          <aside className="hidden w-72 shrink-0 overflow-y-auto border-l border-white/[0.06] bg-[#0b0c0f] sm:block lg:w-80">
            <div className="flex items-center justify-between px-4 py-3">
              <h3 className="text-sm font-semibold text-white">Analytics</h3>
              <button onClick={() => setShowAnalytics(false)} className="text-slate-500 hover:text-white">✕</button>
            </div>
            <div className="grid grid-cols-2 gap-px bg-white/[0.06]">
              <Stat label="Net P&L" value={usd(stats.net, true)} tone={stats.net} />
              <Stat label="Trades" value={String(stats.n)} />
              <Stat label="Win rate" value={`${stats.winRate.toFixed(0)}%`} />
              <Stat label="Profit factor" value={stats.pf === Infinity ? '∞' : stats.pf.toFixed(2)} />
              <Stat label="Avg R" value={stats.avgR != null ? `${stats.avgR.toFixed(2)}R` : '—'} tone={stats.avgR ?? 0} />
              <Stat label="Best / worst" value={`${usd0(stats.best)} / ${usd0(stats.worst)}`} />
            </div>
            <EquityCurve trades={journal} />
            <div className="px-4 pb-2 pt-4 text-xs font-medium text-slate-400">Journal</div>
            {journal.length === 0 && <p className="px-4 text-xs text-slate-600">No trades yet.</p>}
            <ul className="divide-y divide-white/[0.04]">
              {journal.map((t) => (
                <li key={t.id} className="flex items-center justify-between px-4 py-2 text-xs">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className={cn('font-semibold', t.side === 'long' ? 'text-emerald-400' : 'text-red-400')}>
                        {t.side === 'long' ? '▲' : '▼'} {t.symbol}
                      </span>
                      <span className="text-slate-600">{t.interval}</span>
                      {t.reason !== 'manual' && (
                        <span className={cn('rounded px-1 text-[9px] font-bold', t.reason === 'tp' ? 'bg-emerald-500/15 text-emerald-400' : 'bg-red-500/15 text-red-400')}>
                          {t.reason.toUpperCase()}
                        </span>
                      )}
                    </div>
                    <div className="font-mono text-[10px] text-slate-500">{fmtP(t.entry)} → {fmtP(t.exit)} · {t.qty}</div>
                  </div>
                  <div className="text-right">
                    <div className={cn('font-mono font-semibold', t.pnl >= 0 ? 'text-emerald-400' : 'text-red-400')}>{usd(t.pnl, true)}</div>
                    {t.r != null && <div className="font-mono text-[10px] text-slate-500">{t.r >= 0 ? '+' : ''}{t.r.toFixed(2)}R</div>}
                  </div>
                </li>
              ))}
            </ul>
          </aside>
        )}
      </div>

      {/* ---------------- bottom bar (2 rows on mobile, 1 row on desktop) ---------------- */}
      <div className="shrink-0 border-t border-white/[0.06]">
        {/* Row 1: playback + speed + status */}
        <div className="flex h-10 items-center gap-1.5 border-b border-white/[0.04] px-2 sm:hidden">
          <BarBtn onClick={stepBack} disabled={!!pos || revealed <= 1} title="Step back"><Icon d={I.stepB} /></BarBtn>
          <button onClick={() => setPlaying((p) => !p)} disabled={atEnd}
            className="grid h-8 w-10 place-items-center rounded-lg bg-white/10 text-white transition hover:bg-white/15 disabled:opacity-40">
            <Icon d={playing ? I.pause : I.play} />
          </button>
          <BarBtn onClick={step} disabled={atEnd} title="Step forward"><Icon d={I.stepF} /></BarBtn>
          <Cycle value={`${speed}×`} onClick={() => setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length])} title="Speed" />
          <Cycle value={`1:${rr}`} accent onClick={() => setRr(RR_OPTIONS[(RR_OPTIONS.indexOf(rr) + 1) % RR_OPTIONS.length])} title="R:R" />
          <div className="ml-auto flex items-center gap-2 pr-1">
            <div className="text-right">
              <div className="text-[8px] font-semibold tracking-widest text-slate-500">P&L</div>
              <div className={cn('font-mono text-[12px] font-semibold leading-tight', !pos ? 'text-slate-600' : openPnl >= 0 ? 'text-emerald-400' : 'text-red-400')}>
                {pos ? usd(openPnl, true) : '—'}
              </div>
            </div>
            <div className="h-6 w-px bg-white/[0.08]" />
            <div className="text-right">
              <div className="text-[8px] font-semibold tracking-widest text-slate-500">BAL</div>
              <div className="font-mono text-[13px] font-bold text-white">{usd(balance)}</div>
            </div>
          </div>
        </div>

        {/* Row 2 (mobile) / only row (desktop): trade controls */}
        <div className="flex h-12 items-center gap-1.5 px-2 sm:h-14 sm:gap-2">
          {/* Playback controls — desktop only (mobile has row 1) */}
          <div className="hidden sm:flex items-center gap-1.5">
            <BarBtn onClick={stepBack} disabled={!!pos || revealed <= 1} title="Step back (←)"><Icon d={I.stepB} /></BarBtn>
            <button onClick={() => setPlaying((p) => !p)} disabled={atEnd}
              className="grid h-9 w-11 place-items-center rounded-lg bg-white/10 text-white transition hover:bg-white/15 disabled:opacity-40" title="Play / pause">
              <Icon d={playing ? I.pause : I.play} />
            </button>
            <BarBtn onClick={step} disabled={atEnd} title="Step forward (→)"><Icon d={I.stepF} /></BarBtn>
            <Cycle value={`${speed}×`} onClick={() => setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length])} title="Replay speed" />
            <Cycle value={`1:${rr}`} accent onClick={() => setRr(RR_OPTIONS[(RR_OPTIONS.indexOf(rr) + 1) % RR_OPTIONS.length])} title="Default risk:reward" />
            <span className="hidden items-center gap-1.5 whitespace-nowrap text-xs text-slate-500 xl:flex">
              hold <kbd className="rounded border border-white/15 px-1.5 py-0.5 font-sans text-[11px] text-slate-300">Space</kbd> to play
            </span>
          </div>

          {/* Trade controls */}
          <div className="flex flex-1 items-center justify-center gap-1.5 sm:mx-auto sm:flex-none sm:gap-2">
            <div className="flex h-8 items-center rounded-lg border border-white/[0.08] sm:h-9">
              <button onClick={() => setQty((q) => Math.max(qtyStep(price), roundTo(q - qtyStep(price), qtyStep(price))))} disabled={!!pos}
                className="h-full px-2 text-slate-400 hover:text-white disabled:opacity-40 sm:px-2.5">−</button>
              <input
                value={pos ? pos.qty : qty}
                disabled={!!pos}
                onChange={(e) => { const v = Number(e.target.value); if (isFinite(v) && v > 0) setQty(v) }}
                className="w-14 bg-transparent text-center font-mono text-sm font-semibold text-blue-400 outline-none sm:w-16"
              />
              <button onClick={() => setQty((q) => roundTo(q + qtyStep(price), qtyStep(price)))} disabled={!!pos}
                className="h-full px-2 text-slate-400 hover:text-white disabled:opacity-40 sm:px-2.5">+</button>
            </div>

            {!pos ? (
              <>
                <button onClick={() => open('long')} disabled={atEnd}
                  className="flex h-8 items-center gap-1 rounded-lg bg-white/[0.06] px-3 text-sm font-semibold text-white transition hover:bg-emerald-500/20 disabled:opacity-40 sm:h-9 sm:gap-1.5 sm:px-4">
                  <Icon d={I.up} className="text-emerald-400" /> Buy
                </button>
                <button onClick={() => open('short')} disabled={atEnd}
                  className="flex h-8 items-center gap-1 rounded-lg bg-white/[0.06] px-3 text-sm font-semibold text-white transition hover:bg-red-500/20 disabled:opacity-40 sm:h-9 sm:gap-1.5 sm:px-4">
                  <Icon d={I.down} className="text-red-400" /> Sell
                </button>
              </>
            ) : (
              <>
                <span className={cn('hidden whitespace-nowrap font-mono text-sm font-semibold sm:inline', pos.side === 'long' ? 'text-emerald-400' : 'text-red-400')}>
                  {pos.side === 'long' ? '▲ LONG' : '▼ SHORT'} {pos.qty} @ {fmtP(pos.entry)}
                </span>
                <span className={cn('font-mono text-xs font-semibold sm:hidden', pos.side === 'long' ? 'text-emerald-400' : 'text-red-400')}>
                  {pos.side === 'long' ? '▲' : '▼'} {pos.qty}
                </span>
                <button onClick={() => closePosition(price, 'manual')}
                  className="h-8 rounded-lg bg-white/10 px-3 text-sm font-semibold text-white transition hover:bg-white/20 sm:h-9 sm:px-4">
                  Close
                </button>
              </>
            )}
          </div>

          {/* Right side controls */}
          <div className="flex items-center gap-1 ml-auto sm:ml-0">
            <button onClick={toggleMute} title={muted ? 'Unmute' : 'Mute'}
              className={cn('grid h-8 w-8 place-items-center rounded-lg transition sm:h-9 sm:w-9',
                muted ? 'text-slate-500 hover:bg-white/[0.05] hover:text-white' : 'text-slate-300 hover:bg-white/[0.05] hover:text-white')}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M11 5 6 9H3v6h3l5 4V5z" />
                {muted ? <path d="m22 9-6 6M16 9l6 6" /> : <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />}
              </svg>
            </button>
            <button onClick={() => setShowAnalytics((s) => !s)}
              className={cn('hidden h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-medium transition sm:flex',
                showAnalytics ? 'bg-white/10 text-white' : 'text-slate-400 hover:bg-white/[0.05] hover:text-white')}>
              <Icon d={I.chart} /> Analytics
            </button>
          </div>

          {/* Balance — desktop only (mobile has it in row 1) */}
          <div className="ml-2 hidden items-end gap-5 whitespace-nowrap pr-1 sm:flex">
            <div className="text-right">
              <div className="text-[9px] font-semibold tracking-widest text-slate-500">OPEN P&amp;L</div>
              <div className={cn('font-mono text-[15px] font-semibold leading-tight', !pos ? 'text-slate-600' : openPnl >= 0 ? 'text-emerald-400' : 'text-red-400')}>
                {pos ? usd(openPnl, true) : '—'}
              </div>
            </div>
            <div className="h-8 w-px bg-white/[0.08]" />
            <div className="text-right">
              <div className="text-[9px] font-semibold tracking-widest text-slate-500">BALANCE</div>
              <div className="flex items-baseline gap-2 leading-tight">
                <span className={cn('font-mono text-xs', pnlSinceStart >= 0 ? 'text-emerald-400' : 'text-red-400')}>{usd(pnlSinceStart, true)}</span>
                <span className="font-mono text-[17px] font-bold text-white">{usd(balance)}</span>
              </div>
            </div>
            <div className="flex items-center gap-1.5 text-xs text-slate-500">
              <span className={cn('h-1.5 w-1.5 rounded-full', playing ? 'animate-pulse bg-emerald-400' : atEnd ? 'bg-amber-400' : 'bg-slate-500')} />
              {playing ? 'Playing' : atEnd ? 'End' : 'Paused'}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Pieces                                                             */
/* ------------------------------------------------------------------ */

function toCandle(p: PricePoint) {
  return { time: (p.timestamp / 1000) as UTCTimestamp, open: p.open, high: p.high, low: p.low, close: p.close }
}
/** Candle partially formed at fraction f along open -> (low|high) -> (high|low) -> close. */
function formingCandle(b: PricePoint, f: number) {
  const path = b.close >= b.open ? [b.open, b.low, b.high, b.close] : [b.open, b.high, b.low, b.close]
  const segs = [Math.abs(path[1] - path[0]), Math.abs(path[2] - path[1]), Math.abs(path[3] - path[2])]
  const total = segs[0] + segs[1] + segs[2] || 1
  let d = total * f, px = path[0], hi = b.open, lo = b.open
  for (let i = 0; i < 3; i++) {
    const t = segs[i] ? Math.min(1, d / segs[i]) : 1
    px = path[i] + (path[i + 1] - path[i]) * t
    hi = Math.max(hi, px); lo = Math.min(lo, px)
    if (t < 1) break
    d -= segs[i]
  }
  return { time: (b.timestamp / 1000) as UTCTimestamp, open: b.open, high: hi, low: lo, close: px }
}

function toVol(p: PricePoint) {
  return { time: (p.timestamp / 1000) as UTCTimestamp, value: p.volume, color: p.close >= p.open ? 'rgba(38,166,154,0.35)' : 'rgba(239,83,80,0.35)' }
}

function PositionOverlay({ pos, geo, price, openPnl, chipBase, onDrag, onClose }: {
  pos: OpenPosition
  geo: { w: number; h: number; scaleW: number; entryX: number | null; entryY: number | null; slY: number | null; tpY: number | null }
  price: number
  openPnl: number
  chipBase: string
  onDrag: (w: 'sl' | 'tp') => void
  onClose: () => void
}) {
  const right = geo.w - geo.scaleW
  const x0 = Math.max(0, Math.min(right, geo.entryX ?? 0))
  const boxW = Math.max(0, right - x0)
  const ey = geo.entryY!
  const slPnl = pos.sl != null ? (pos.sl - pos.entry) * pos.qty * (pos.side === 'long' ? 1 : -1) : null
  const tpPnl = pos.tp != null ? (pos.tp - pos.entry) * pos.qty * (pos.side === 'long' ? 1 : -1) : null
  const style = { ['--sw' as any]: `${geo.scaleW}px` }
  return (
    <div className="pointer-events-none absolute inset-0 z-10" style={style}>
      <svg className="absolute inset-0" width={geo.w} height={geo.h}>
        {geo.tpY != null && (
          <rect x={x0} width={boxW} y={Math.min(ey, geo.tpY)} height={Math.abs(geo.tpY - ey)} fill="rgba(38,166,154,0.10)" />
        )}
        {geo.slY != null && (
          <rect x={x0} width={boxW} y={Math.min(ey, geo.slY)} height={Math.abs(geo.slY - ey)} fill="rgba(239,83,80,0.10)" />
        )}
        <line x1={x0} x2={right} y1={ey} y2={ey} stroke="#9aa3b2" strokeWidth={1} />
      </svg>

      {(['tp', 'sl'] as const).map((k) => {
        const y = k === 'tp' ? geo.tpY : geo.slY
        if (y == null) return null
        return (
          <div key={k} onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); onDrag(k) }}
            title={`Drag to move ${k === 'tp' ? 'take profit' : 'stop loss'}`}
            className="group pointer-events-auto absolute left-0 h-3 -translate-y-1/2 cursor-ns-resize"
            style={{ top: y, width: right }}>
            <div className={cn('absolute inset-x-0 top-1/2 h-px opacity-0 transition group-hover:opacity-100', k === 'tp' ? 'bg-emerald-400' : 'bg-red-400')} />
          </div>
        )
      })}
      {geo.tpY != null && tpPnl != null && (
        <div onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); onDrag('tp') }}
          className={cn(chipBase, 'cursor-ns-resize bg-[#1f8f7a] text-white ring-white/40 hover:ring-1')} style={{ top: geo.tpY }}>
          <span className="mr-1.5 opacity-60">⋮⋮</span>
          TP {fmtP(pos.tp!)} · {usd0(tpPnl)}
        </div>
      )}
      <div className="pointer-events-auto absolute right-[calc(var(--sw)+6px)] flex -translate-y-1/2 gap-1" style={{ top: ey }}>
        <span className={cn('rounded border bg-[#08090b] px-2 py-[3px] font-mono text-[11px] font-semibold',
          openPnl >= 0 ? 'border-emerald-500/60 text-emerald-400' : 'border-red-500/60 text-red-400')}>
          {usd0(openPnl)}
        </span>
        <span className="rounded border border-blue-500/70 bg-[#08090b] px-2 py-[3px] font-mono text-[11px] font-semibold text-slate-200">
          <span className="text-blue-400">{pos.qty}</span> @ {fmtP(pos.entry)}
        </span>
        <button onClick={onClose} title={`Close at ${fmtP(price)}`}
          className="rounded border border-white/15 bg-[#08090b] px-1.5 text-[11px] text-slate-400 hover:text-white">✕</button>
      </div>
      {geo.slY != null && slPnl != null && (
        <div onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); onDrag('sl') }}
          className={cn(chipBase, 'cursor-ns-resize bg-[#d84541] text-white ring-white/40 hover:ring-1')} style={{ top: geo.slY }}>
          <span className="mr-1.5 opacity-60">⋮⋮</span>
          SL {fmtP(pos.sl!)} · {usd0(slPnl)}
        </div>
      )}
    </div>
  )
}

function EquityCurve({ trades }: { trades: ClosedTrade[] }) {
  const pts = useMemo(() => {
    const chrono = [...trades].reverse()
    let eq = 0
    return [0, ...chrono.map((t) => (eq += t.pnl))]
  }, [trades])
  if (pts.length < 2) return null
  const W = 288, H = 70
  const min = Math.min(...pts), max = Math.max(...pts)
  const span = max - min || 1
  const d = pts.map((v, i) => `${i ? 'L' : 'M'}${(i / (pts.length - 1)) * W},${H - ((v - min) / span) * H}`).join(' ')
  const last = pts[pts.length - 1]
  const zeroY = H - ((0 - min) / span) * H
  return (
    <div className="px-4 pt-4">
      <div className="mb-1 text-xs font-medium text-slate-400">Equity</div>
      <svg width={W} height={H} className="overflow-visible">
        <line x1={0} x2={W} y1={zeroY} y2={zeroY} stroke="#2a2e37" strokeDasharray="3 3" />
        <path d={d} fill="none" stroke={last >= 0 ? C.up : C.down} strokeWidth={1.75} />
      </svg>
    </div>
  )
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: number }) {
  return (
    <div className="bg-[#0b0c0f] px-4 py-3">
      <div className="text-[10px] text-slate-500">{label}</div>
      <div className={cn('mt-0.5 font-mono text-sm font-semibold',
        tone == null || tone === 0 ? 'text-slate-100' : tone > 0 ? 'text-emerald-400' : 'text-red-400')}>{value}</div>
    </div>
  )
}

function Divider() {
  return <div className="mx-1.5 h-5 w-px bg-white/[0.08]" />
}
function ToolbarBtn({ children, onClick, title, className }: { children: React.ReactNode; onClick: () => void; title?: string; className?: string }) {
  return (
    <button onClick={onClick} title={title}
      className={cn('flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px] text-slate-400 transition hover:bg-white/[0.06] hover:text-white', className)}>
      {children}
    </button>
  )
}
function RailBtn({ children, onClick, title, active, disabled }: { children: React.ReactNode; onClick: () => void; title?: string; active?: boolean; disabled?: boolean }) {
  return (
    <button onClick={onClick} title={title} disabled={disabled}
      className={cn('grid h-8 w-8 place-items-center rounded-md transition disabled:opacity-30',
        active ? 'bg-white/10 text-white' : 'text-slate-400 hover:bg-white/[0.06] hover:text-white')}>
      {children}
    </button>
  )
}
function BarBtn({ children, onClick, title, disabled }: { children: React.ReactNode; onClick: () => void; title?: string; disabled?: boolean }) {
  return (
    <button onClick={onClick} title={title} disabled={disabled}
      className="grid h-9 w-9 place-items-center rounded-lg text-slate-300 transition hover:bg-white/[0.06] hover:text-white disabled:opacity-30">
      {children}
    </button>
  )
}
function Cycle({ value, onClick, title, accent }: { value: string; onClick: () => void; title?: string; accent?: boolean }) {
  return (
    <button onClick={onClick} title={title}
      className="flex h-9 items-center gap-1 rounded-lg border border-white/[0.08] px-2.5 font-mono text-sm text-slate-200 transition hover:bg-white/[0.06]">
      {accent && <span className="text-blue-400">⌁</span>}
      {value}
      <Icon d={I.up} className="h-3 w-3 text-slate-500" />
    </button>
  )
}

const QUICK_PICKS: { symbol: string; name: string }[] = [
  { symbol: 'GC=F', name: 'Gold Futures' },
  { symbol: 'BTC-USD', name: 'Bitcoin USD' },
  { symbol: 'ETH-USD', name: 'Ethereum USD' },
  { symbol: 'EURUSD=X', name: 'EUR / USD' },
  { symbol: 'SPY', name: 'S&P 500 ETF' },
  { symbol: 'QQQ', name: 'Nasdaq 100 ETF' },
  { symbol: 'AAPL', name: 'Apple' },
  { symbol: 'NVDA', name: 'NVIDIA' },
  { symbol: 'TSLA', name: 'Tesla' },
  { symbol: 'MSFT', name: 'Microsoft' },
]

function SymbolSearch({ current, onPick }: { current: string; onPick: (symbol: string) => void }) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [results, setResults] = useState<{ symbol: string; name: string; region?: string | null }[]>([])
  const [busy, setBusy] = useState(false)
  const [hi, setHi] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const term = q.trim()
    if (!term) { setResults([]); return }
    setBusy(true)
    const id = window.setTimeout(async () => {
      try {
        const r: SymbolSearchResult[] = await marketApi.searchSymbols(term)
        setResults(r.slice(0, 12))
      } catch { setResults([]) } finally { setBusy(false) }
    }, 220)
    return () => window.clearTimeout(id)
  }, [q])

  useEffect(() => {
    const h = (e: MouseEvent) => { if (!boxRef.current?.contains(e.target as Node)) setOpen(false) }
    window.addEventListener('mousedown', h)
    return () => window.removeEventListener('mousedown', h)
  }, [])

  const list = q.trim()
    ? results.length ? results : [{ symbol: q.trim().toUpperCase(), name: busy ? 'Searching…' : 'Use this ticker' }]
    : QUICK_PICKS
  useEffect(() => setHi(0), [q, results.length])

  const pick = (sym: string) => {
    onPick(sym.toUpperCase())
    setQ(''); setOpen(false); inputRef.current?.blur()
  }

  return (
    <div ref={boxRef} className="relative">
      <div className={cn('flex h-8 items-center gap-2 rounded-full pl-3 pr-2 transition',
        open ? 'bg-white/[0.1] ring-1 ring-white/15' : 'bg-white/[0.06] hover:bg-white/[0.09]')}>
        <Icon d={I.search} className="h-3.5 w-3.5 text-slate-400" />
        <input
          ref={inputRef}
          value={q}
          onFocus={() => setOpen(true)}
          onChange={(e) => { setQ(e.target.value); setOpen(true) }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(list.length - 1, h + 1)) }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(0, h - 1)) }
            else if (e.key === 'Enter') { e.preventDefault(); if (list[hi]) pick(list[hi].symbol) }
            else if (e.key === 'Escape') { setOpen(false); inputRef.current?.blur() }
          }}
          placeholder={current}
          spellCheck={false}
          className="w-28 bg-transparent text-sm font-semibold tracking-wide text-white placeholder:text-white outline-none focus:placeholder:text-slate-500"
        />
        {busy && <span className="h-3 w-3 animate-spin rounded-full border-2 border-slate-600 border-t-white" />}
      </div>
      {open && (
        <div className="absolute left-0 top-10 z-50 w-80 overflow-hidden rounded-lg border border-white/[0.08] bg-[#0e1014] shadow-2xl">
          <div className="px-3 pb-1 pt-2.5 text-[10px] font-medium text-slate-500">{q.trim() ? 'Results' : 'Popular markets'}</div>
          <ul className="max-h-80 overflow-y-auto pb-1">
            {list.map((r, i) => (
              <li key={r.symbol + i}>
                <button
                  onMouseEnter={() => setHi(i)}
                  onClick={() => pick(r.symbol)}
                  className={cn('flex w-full items-center gap-3 px-3 py-2 text-left', i === hi && 'bg-white/[0.06]')}>
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white/[0.08] text-[10px] font-bold text-slate-300">{r.symbol[0]}</span>
                  <span className="w-20 shrink-0 truncate font-mono text-[13px] font-semibold text-white">{r.symbol}</span>
                  <span className="flex-1 truncate text-xs text-slate-400">{r.name}</span>
                  {'region' in r && r.region ? <span className="text-[10px] text-slate-600">{String(r.region)}</span> : null}
                </button>
              </li>
            ))}
          </ul>
          <div className="flex gap-3 border-t border-white/[0.06] px-3 py-1.5 text-[10px] text-slate-600">
            <span>↑↓ navigate</span><span>↵ load</span><span>esc close</span>
          </div>
        </div>
      )}
    </div>
  )
}

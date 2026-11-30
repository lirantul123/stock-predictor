import { useState, useCallback, useMemo } from 'react'
import { Chart } from '../Chart/Chart'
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

export function PracticeTrading() {
  const [scenario, setScenario] = useState<Scenario | null>(null)
  const [loading, setLoading] = useState(false)
  const [revealed, setRevealed] = useState(0)
  const [position, setPosition] = useState<'long' | 'short' | null>(null)
  const [entryIndex, setEntryIndex] = useState<number | null>(null)
  const [finished, setFinished] = useState(false)

  const loadScenario = useCallback(async () => {
    setLoading(true)
    try {
      const { data } = await api.get<Scenario>('/api/practice/random')
      setScenario(data)
      setRevealed(data.cutoff)
      setPosition(null)
      setEntryIndex(null)
      setFinished(false)
    } catch {
      toast({ type: 'error', title: 'Failed to load scenario' })
    } finally {
      setLoading(false)
    }
  }, [])

  const takePosition = (side: 'long' | 'short') => {
    if (position) return
    setPosition(side)
    setEntryIndex(revealed - 1)
  }

  const entryPrice = entryIndex != null && scenario ? scenario.history[entryIndex].close : null
  const currentIndex = Math.min(revealed - 1, (scenario?.history.length ?? 1) - 1)
  const currentPrice = scenario ? scenario.history[currentIndex]?.close : null

  const pnlPct =
    entryPrice && currentPrice
      ? ((currentPrice - entryPrice) / entryPrice) * 100 * (position === 'short' ? -1 : 1)
      : 0

  const outcome =
    finished && entryPrice && currentPrice
      ? pnlPct > 0
        ? 'win'
        : pnlPct < 0
          ? 'loss'
          : 'flat'
      : null

  const chartData = useMemo(
    () => (scenario ? scenario.history.slice(0, revealed).map((p) => ({
      timestamp: p.timestamp,
      open: p.open,
      high: p.high,
      low: p.low,
      close: p.close,
      volume: p.volume,
    })) : []),
    [scenario, revealed],
  )


  if (!scenario) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 p-8">
        <h2 className="text-2xl font-bold text-slate-100">Practice Trading</h2>
        <p className="max-w-md text-center text-sm text-slate-400">
          A random symbol and a random point in its history. Decide long or short,
          then reveal bars one at a time to see if you were right. No real money.
        </p>
        <button
          onClick={loadScenario}
          disabled={loading}
          className="rounded-xl bg-primary-600 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-primary-500 disabled:opacity-50"
        >
          {loading ? 'Loading…' : 'Start a round'}
        </button>
      </div>
    )
  }

  const atEnd = revealed >= scenario.history.length
  const canReveal = !atEnd && !finished

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto p-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="font-mono text-xl font-bold text-slate-100">{scenario.symbol}</h2>
          <p className="text-xs text-slate-500">
            Bar {revealed} of {scenario.history.length} · {position ? `In ${position.toUpperCase()}` : 'No position'}
          </p>
        </div>
        <button
          onClick={loadScenario}
          disabled={loading}
          className="rounded-lg border border-slate-700 bg-slate-900/60 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
        >
          New round
        </button>
      </div>

      <div className="relative h-[clamp(300px,50vh,520px)] overflow-hidden rounded-2xl border border-slate-800/70 bg-slate-900/30">
        <Chart
          data={chartData}
          symbol={scenario.symbol}
          predictions={[]}
          enabledIndicators={[]}
          volume={true}
          chartType="candles"
          onReady={() => {}}
          drawingMode="none"
          trendlines={[]}
          onTrendlinesChange={() => {}}
          onDrawingModeChange={() => {}}
          className="h-full"
        />
      </div>

      {/* Position controls */}
      <div className="flex flex-wrap items-center gap-2">
        {!position && (
          <>
            <button
              onClick={() => takePosition('long')}
              className="rounded-xl bg-green-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-green-500"
            >
              Go Long
            </button>
            <button
              onClick={() => takePosition('short')}
              className="rounded-xl bg-red-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-red-500"
            >
              Go Short
            </button>
          </>
        )}
        {position && canReveal && (
          <>
            <button
              onClick={() => setRevealed((r) => Math.min(r + 1, scenario.history.length))}
              className="rounded-xl bg-primary-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-primary-500"
            >
              Next bar
            </button>
            <button
              onClick={() => setRevealed(scenario.history.length)}
              className="rounded-xl border border-slate-700 bg-slate-900/60 px-5 py-2.5 text-sm font-medium text-slate-300 hover:bg-slate-800"
            >
              Reveal all
            </button>
          </>
        )}
        {position && atEnd && !finished && (
          <button
            onClick={() => setFinished(true)}
            className="rounded-xl bg-yellow-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-yellow-500"
          >
            End round
          </button>
        )}
      </div>

      {/* P&L readout */}
      {position && entryPrice != null && currentPrice != null && (
        <div className="rounded-xl border border-slate-800/70 bg-slate-900/40 p-4">
          <div className="grid grid-cols-3 gap-3 text-sm">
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
              <p
                className={cn(
                  'font-mono font-bold',
                  pnlPct > 0 ? 'text-green-400' : pnlPct < 0 ? 'text-red-400' : 'text-slate-300',
                )}
              >
                {pnlPct >= 0 ? '+' : ''}
                {pnlPct.toFixed(2)}%
              </p>
            </div>
          </div>
          {finished && outcome && (
            <p
              className={cn(
                'mt-3 text-center text-lg font-bold',
                outcome === 'win' ? 'text-green-400' : outcome === 'loss' ? 'text-red-400' : 'text-slate-300',
              )}
            >
              {outcome === 'win' ? '✓ Win' : outcome === 'loss' ? '✗ Loss' : '— Flat'}
            </p>
          )}
        </div>
      )}
    </div>
  )
}

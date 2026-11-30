import { cn } from '@/utils/helpers'
import type { DrawingMode } from './TrendlineToolbar'

/** Vertical TradingView-style drawing tool rail, shared by Predictor and Practice charts. */
const TOOLS: { id: DrawingMode; title: string; d: string }[] = [
  { id: 'none', title: 'Cursor', d: 'M12 3v18M3 12h18' },
  { id: 'line', title: 'Trend line', d: 'M5 19L19 5M5 19a1.5 1.5 0 1 0 0-.01M19 5a1.5 1.5 0 1 0 0-.01' },
  { id: 'ray', title: 'Ray (extends right)', d: 'M5 19L21 3M5 19a1.5 1.5 0 1 0 0-.01' },
  { id: 'extended', title: 'Extended line', d: 'M2 22L22 2M9 15a1.5 1.5 0 1 0 0-.01M15 9a1.5 1.5 0 1 0 0-.01' },
  { id: 'horizontal', title: 'Horizontal line', d: 'M3 12h18M12 12a1.5 1.5 0 1 0 0-.01' },
  { id: 'vertical', title: 'Vertical line', d: 'M12 3v18M12 12a1.5 1.5 0 1 0 0-.01' },
  { id: 'erase', title: 'Eraser (click a line)', d: 'M16 3l5 5-11 11H5v-5zM9 9l6 6M10 19h11' },
]

interface DrawingRailProps {
  mode: DrawingMode
  onModeChange: (m: DrawingMode) => void
  onClear: () => void
  lineCount?: number
  children?: React.ReactNode
  className?: string
}

export function DrawingRail({ mode, onModeChange, onClear, lineCount = 0, children, className }: DrawingRailProps) {
  return (
    <div className={cn('flex w-11 shrink-0 flex-col items-center gap-1 border-r border-white/[0.06] bg-[#08090b] py-2', className)}>
      {TOOLS.map((t) => (
        <button
          key={t.id}
          type="button"
          title={t.title}
          aria-label={t.title}
          aria-pressed={mode === t.id}
          onClick={() => onModeChange(mode === t.id && t.id !== 'none' ? 'none' : t.id)}
          className={cn(
            'grid h-8 w-8 place-items-center rounded-md transition',
            mode === t.id ? 'bg-white/10 text-white' : 'text-slate-400 hover:bg-white/[0.06] hover:text-white',
          )}
        >
          <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
            <path d={t.d} />
          </svg>
        </button>
      ))}
      {children && <div className="my-1 h-px w-6 bg-white/[0.08]" />}
      {children}
      <div className="my-1 h-px w-6 bg-white/[0.08]" />
      <button
        type="button"
        title="Remove all drawings"
        aria-label="Remove all drawings"
        disabled={lineCount === 0}
        onClick={onClear}
        className="grid h-8 w-8 place-items-center rounded-md text-slate-400 transition hover:bg-white/[0.06] hover:text-white disabled:opacity-30"
      >
        <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinejoin="round">
          <path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13" />
        </svg>
      </button>
    </div>
  )
}

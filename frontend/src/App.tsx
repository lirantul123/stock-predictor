import { useEffect, useState } from 'react'
import { Header } from './components/Header/Header'
import { Sidebar } from './components/Layout/Sidebar'
import { Dashboard } from './components/Dashboard/Dashboard'
import { PracticeTrading } from './components/Practice/PracticeTrading'
import { SettingsPanel } from './components/Settings/SettingsPanel'
import { ToastContainer } from './components/Toast/Toast'
import { useUIStore } from './stores'
import { cn } from './utils/helpers'

type View = 'predictor' | 'practice'

function App() {
  const { sidebarOpen, settings } = useUIStore()
  const [view, setView] = useState<View>('predictor')
  const isDark = settings.theme === 'dark' || (settings.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)

  useEffect(() => {
    const root = document.documentElement
    if (isDark) {
      root.classList.add('dark')
      root.classList.remove('light')
    } else {
      root.classList.add('light')
      root.classList.remove('dark')
    }
  }, [isDark])

  return (
    <div
      className={cn(
        'min-h-screen flex flex-col',
        isDark ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-900',
      )}
    >
      <ToastContainer />
      <Header view={view} />
      {/* View switcher */}
      <div className="flex h-10 items-end gap-5 border-b border-white/[0.06] bg-slate-950/80 px-5">
        {(['predictor', 'practice'] as View[]).map((v) => (
          <button
            key={v}
            onClick={() => setView(v)}
            className={cn(
              '-mb-px border-b-2 pb-2.5 text-[13px] font-medium transition-colors',
              view === v
                ? 'border-white text-white'
                : 'border-transparent text-slate-500 hover:text-slate-200',
            )}
          >
            {v === 'predictor' ? 'Predictor' : 'Practice Trading'}
          </button>
        ))}
      </div>
      <div className="flex-1 flex">
        {view === 'predictor' && <Sidebar isOpen={sidebarOpen} onClose={() => useUIStore.getState().setSidebarOpen(false)} />}
        <main className="flex-1 lg:ml-0 min-w-0 overflow-hidden">
          {view === 'predictor' ? <Dashboard /> : <PracticeTrading />}
        </main>
      </div>
      <SettingsPanel />
    </div>
  )
}

export default App

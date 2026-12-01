// Synthesized trade sounds (Web Audio, no asset files).
const MUTE_KEY = 'practice.muted'

let ctx: AudioContext | null = null
let master: GainNode | null = null
let muted = (() => {
  try { return localStorage.getItem(MUTE_KEY) === '1' } catch { return false }
})()

function audio(): { a: AudioContext; out: GainNode } | null {
  try {
    if (!ctx) {
      ctx = new (window.AudioContext || (window as any).webkitAudioContext)()
      const comp = ctx.createDynamicsCompressor()
      master = ctx.createGain()
      master.gain.value = 0.9
      master.connect(comp).connect(ctx.destination)
    }
    if (ctx.state === 'suspended') void ctx.resume()
    return { a: ctx, out: master! }
  } catch {
    return null
  }
}

/** Bell-ish note: fundamental + soft overtones, fast attack, smooth decay. */
function note(freq: number, at: number, dur: number, vol: number, bright = 1) {
  const s = audio()
  if (!s) return
  const { a, out } = s
  const t = a.currentTime + at
  const env = a.createGain()
  env.gain.setValueAtTime(0.0001, t)
  env.gain.exponentialRampToValueAtTime(vol, t + 0.006)
  env.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  const lp = a.createBiquadFilter()
  lp.type = 'lowpass'
  lp.frequency.setValueAtTime(2200 + 3000 * bright, t)
  lp.frequency.exponentialRampToValueAtTime(900, t + dur)
  env.connect(lp).connect(out)
  for (const [mult, g, type] of [[1, 1, 'sine'], [2, 0.35 * bright, 'sine'], [3, 0.12 * bright, 'triangle']] as const) {
    const o = a.createOscillator()
    const og = a.createGain()
    o.type = type
    o.frequency.setValueAtTime(freq * mult, t)
    og.gain.value = g
    o.connect(og).connect(env)
    o.start(t)
    o.stop(t + dur + 0.05)
  }
}

/** Pitch sweep with low-pass, for whooshy / thud sounds. */
function sweep(from: number, to: number, at: number, dur: number, vol: number, type: OscillatorType) {
  const s = audio()
  if (!s) return
  const { a, out } = s
  const t = a.currentTime + at
  const o = a.createOscillator()
  const env = a.createGain()
  const lp = a.createBiquadFilter()
  lp.type = 'lowpass'
  lp.frequency.value = 1400
  o.type = type
  o.frequency.setValueAtTime(from, t)
  o.frequency.exponentialRampToValueAtTime(to, t + dur)
  env.gain.setValueAtTime(0.0001, t)
  env.gain.exponentialRampToValueAtTime(vol, t + 0.01)
  env.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  o.connect(env).connect(lp).connect(out)
  o.start(t)
  o.stop(t + dur + 0.05)
}

const play = (fn: () => void) => () => { if (!muted) fn() }

export const tradeSounds = {
  // crisp upward "click-ding"
  long: play(() => {
    sweep(300, 900, 0, 0.08, 0.12, 'triangle')
    note(880, 0.05, 0.35, 0.22)
    note(1318.5, 0.1, 0.45, 0.16)
  }),
  // crisp downward "click-dong"
  short: play(() => {
    sweep(900, 300, 0, 0.08, 0.12, 'triangle')
    note(659.25, 0.05, 0.35, 0.22)
    note(440, 0.1, 0.45, 0.18)
  }),
  // celebratory major arpeggio + sparkle
  takeProfit: play(() => {
    const seq = [523.25, 659.25, 783.99, 1046.5]
    seq.forEach((f, i) => note(f, i * 0.075, 0.6, 0.2))
    note(1567.98, 0.32, 0.9, 0.12, 1.5)
    note(2093, 0.38, 0.9, 0.08, 1.5)
  }),
  // soft, muted descending thud (not harsh)
  stopLoss: play(() => {
    sweep(220, 70, 0, 0.35, 0.3, 'sine')
    note(311.13, 0.02, 0.4, 0.14, 0.2)
    note(233.08, 0.16, 0.6, 0.14, 0.2)
  }),
}

export const isMuted = () => muted
export function setMuted(m: boolean) {
  muted = m
  try { localStorage.setItem(MUTE_KEY, m ? '1' : '0') } catch { /* ignore */ }
}

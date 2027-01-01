import {
  type FocusEvent, type KeyboardEvent, type ReactNode, type Ref, useCallback, useEffect, useRef, useState, useSyncExternalStore,
} from 'react'
import { engineState, loadEngine, onEngineChange } from '../engine/engine.ts'

/** Starts the text engine and tells whether it can be used yet. */
export function useEngine(): boolean {
  const state = useSyncExternalStore(onEngineChange, engineState, () => 'loading' as const)
  useEffect(() => { loadEngine().catch(() => { /* Text stays plain. engineState() says so. */ }) }, [])
  return state === 'ready'
}

export const classes = (...names: (string | false | undefined)[]): string => names.filter(Boolean).join(' ')

const PATHS = {
  send: 'M10 16V4M4.5 9.5 10 4l5.5 5.5',
  attach: 'm15.5 9-6 6a3.6 3.6 0 0 1-5-5l6.3-6.3a2.4 2.4 0 0 1 3.4 3.4L8 13.3a1.2 1.2 0 0 1-1.7-1.7L12 6',
  check: 'm4 10.5 4 4 8-9',
  cross: 'm5 5 10 10M15 5 5 15',
  open: 'm7 4 6 6-6 6',
  copy: 'M7 7V4h9v9h-3M4 7h9v9H4z',
  alert: 'M10 6v5M10 14v.01M10 2.5a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15z',
  file: 'M11.5 3H5v14h10V6.5zM11.5 3v3.5H15',
  retry: 'M15.5 10A5.5 5.5 0 1 1 13.7 5.9M14 3v3.2h-3.2',
  back: 'm13 4-6 6 6 6',
  skip: 'M5 10h10',
  edit: 'M4 16l.8-3.4 8.3-8.3a1.7 1.7 0 0 1 2.4 0l.2.2a1.7 1.7 0 0 1 0 2.4l-8.3 8.3zM11.8 5.6l2.6 2.6',
  chart: 'M4 16.5h12M6 14V9.5M10 14V4.5M14 14V7',
  table: 'M3.5 4.5h13v11h-13zM3.5 8.5h13M8.5 4.5v11',
  good: 'M6.5 9.2 9.6 3a1.7 1.7 0 0 1 1.6 2l-.6 3.2h4.2a1.5 1.5 0 0 1 1.5 1.8l-1 5.2a1.5 1.5 0 0 1-1.5 1.2H6.5zM6.5 9.2H3.8v7.2h2.7',
  bad: 'M13.5 10.8 10.4 17a1.7 1.7 0 0 1-1.6-2l.6-3.2H5.2A1.5 1.5 0 0 1 3.7 10l1-5.2a1.5 1.5 0 0 1 1.5-1.2h7.3zM13.5 10.8h2.7V3.6h-2.7',
} as const

export function Icon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg className="ai-icon" viewBox="0 0 20 20" aria-hidden="true">
      <path d={PATHS[name]} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export const StopIcon = () => (
  <svg className="ai-icon" viewBox="0 0 20 20" aria-hidden="true"><rect x="5.5" y="5.5" width="9" height="9" rx="1.5" fill="currentColor" /></svg>
)

/** Three dots that take turns. They stand still when the visitor asks for less movement. */
export const Working = () => <span className="ai-working" aria-hidden="true"><i /><i /><i /></span>

/** Read by screen readers, not shown. */
export const Hidden = ({ children }: { children: ReactNode }) => <span className="ai-hidden">{children}</span>

export function seconds(n: number): string {
  if (n < 1) return 'less than a second'
  const whole = Math.round(n)
  if (whole < 60) return `${whole} second${whole === 1 ? '' : 's'}`
  const minutes = Math.floor(whole / 60), rest = whole % 60
  return `${minutes} min${rest ? ` ${rest} s` : ''}`
}

/** A short time for the end of a line: `0.4 s`, `12 s`, `1 min 5 s`. */
export function shortTime(n: number): string {
  const tenths = Math.max(0.1, Math.round(n * 10) / 10)
  return tenths < 10 ? `${tenths} s` : Math.round(n) < 60 ? `${Math.round(n)} s` : seconds(n)
}

/** True when Enter means "send" in a text field. */
export function sends(event: KeyboardEvent): boolean {
  if (event.key !== 'Enter' || event.shiftKey) return false
  // Phones have no Shift+Enter, so there Enter starts a new line.
  if (touchOnly()) return false
  // Enter also picks a word in Japanese, Chinese and Korean keyboards. Safari only shows that as 229.
  return !event.nativeEvent.isComposing && event.keyCode !== 229
}

export const touchOnly = (): boolean => window.matchMedia?.('(hover: none) and (pointer: coarse)').matches ?? false

/** Whole seconds since `running` became true. Stays at the last value afterwards. */
export function useElapsed(running: boolean): number {
  const [elapsed, setElapsed] = useState(0)
  useEffect(() => {
    if (!running) return
    const start = performance.now()
    setElapsed(0)
    const timer = setInterval(() => setElapsed(Math.floor((performance.now() - start) / 1000)), 1000)
    return () => { clearInterval(timer); setElapsed((performance.now() - start) / 1000) }
  }, [running])
  return elapsed
}

/**
 * A row of small buttons that counts as one stop for the Tab key. The arrow keys move inside it,
 * so a long chat does not need five presses for every answer.
 */
export function Bar({ label, children }: { label: string; children: ReactNode }) {
  const bar = useRef<HTMLDivElement>(null)
  const current = useRef<HTMLButtonElement>(undefined)
  const buttons = () => [...bar.current!.querySelectorAll('button')]
  const mark = () => {
    const all = buttons()
    if (!current.current || !all.includes(current.current)) current.current = all[0]
    for (const b of all) b.tabIndex = b === current.current ? 0 : -1
  }
  useEffect(mark)

  function focus(event: FocusEvent) {
    current.current = event.target as HTMLButtonElement
    mark()
  }
  function key(event: KeyboardEvent) {
    const all = buttons(), at = all.indexOf(event.target as HTMLButtonElement)
    const forward = getComputedStyle(bar.current!).direction === 'rtl' ? -1 : 1
    const to = event.key === 'ArrowRight' ? at + forward : event.key === 'ArrowLeft' ? at - forward
      : event.key === 'Home' ? 0 : event.key === 'End' ? all.length - 1 : undefined
    if (to === undefined) return
    event.preventDefault()
    all[(to + all.length) % all.length]!.focus()
  }
  return <div ref={bar} role="toolbar" aria-label={label} className="ai-bar" onFocus={focus} onKeyDown={key}>{children}</div>
}

/** A small button with only a picture. The browser shows its name on hover. */
export function IconButton({ icon, label, off = false, pressed, expanded, onClick, ref }: {
  icon: keyof typeof PATHS
  label: string
  off?: boolean
  pressed?: boolean
  expanded?: boolean
  onClick: () => void
  ref?: Ref<HTMLButtonElement>
}) {
  return (
    <button
      ref={ref} type="button" className="ai-quiet ai-only-icon" aria-label={label} title={label}
      aria-disabled={off || undefined} aria-pressed={pressed} aria-expanded={expanded} onClick={() => { if (!off) onClick() }}
    >
      <Icon name={icon} />
    </button>
  )
}

export interface VersionProps {
  /** How many versions there are. The switch appears from two on. */
  versions?: number
  /** The one on screen. The first is 0. */
  version?: number
  onVersionChange?: (version: number) => void
}

/** `‹ 2 of 3 ›` */
export function Versions({ versions = 1, version = 0, onVersionChange }: VersionProps) {
  if (versions < 2 || !onVersionChange) return null
  return (
    <span role="group" aria-label="Versions" className="ai-versions">
      <IconButton icon="back" label="Previous version" off={version <= 0} onClick={() => onVersionChange(version - 1)} />
      <span aria-live="polite"><Hidden>Version </Hidden>{version + 1} of {versions}</span>
      <IconButton icon="open" label="Next version" off={version >= versions - 1} onClick={() => onVersionChange(version + 1)} />
    </span>
  )
}

/** Copies text and says for two seconds how it went. */
export function CopyButton({ text, what = 'code', onlyIcon = false }: { text: string; what?: string; onlyIcon?: boolean }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const copy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(text)
      setState('copied')
    } catch { setState('failed') }
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setState('idle'), 2000)
  }, [text])
  const said = state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy failed' : ''
  const icon = <Icon name={state === 'copied' ? 'check' : state === 'failed' ? 'cross' : 'copy'} />
  return (
    <>
      {onlyIcon
        ? <button type="button" className="ai-quiet ai-only-icon" aria-label={`Copy ${what}`} title={`Copy ${what}`} onClick={copy}>{icon}</button>
        : <button type="button" className="ai-quiet" onClick={copy}>{icon}{said || <>Copy<Hidden> {what}</Hidden></>}</button>}
      {/* Outside the button, because changes inside a button are not always read out. */}
      <span role="status" className="ai-hidden">{said}</span>
    </>
  )
}

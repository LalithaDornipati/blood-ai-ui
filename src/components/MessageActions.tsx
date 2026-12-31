import { type FormEvent, type KeyboardEvent, useEffect, useId, useRef, useState } from 'react'
import { Bar, classes, CopyButton, Icon, IconButton, Versions, type VersionProps } from './shared.tsx'

export type Rating = 'good' | 'bad'

export interface MessageActionsProps extends VersionProps {
  /** What the copy button copies: the answer as it came, in Markdown. */
  text: string
  /** Asks for a new answer. Add it as a version, so that the old one is not lost. */
  onRetry?: () => void
  /**
   * Called when someone rates the version on screen, and again when they say why.
   * `null` means they took it back. If it throws or rejects, the buttons go back too.
   */
  onRate?: (rating: Rating | null, details: { version: number; reason?: string }) => void | Promise<void>
  /** The saved rating of the version on screen. Leave it out and the component remembers it. */
  rating?: Rating | null
  /** Short answers to "What was wrong?". An empty list asks nothing. */
  reasons?: string[]
  className?: string
}

const REASONS = ['Not correct', 'Not what I asked', 'Too long']

/** Copy, try again, rate, and switch between versions. */
export function MessageActions(
  { text, onRetry, onRate, rating, reasons = REASONS, versions = 1, version = 0, onVersionChange, className }: MessageActionsProps,
) {
  const id = useId()
  const [own, setOwn] = useState<Record<number, Rating | null>>({})
  /** The version whose rating is being explained. */
  const [asking, setAsking] = useState<number>()
  const [note, setNote] = useState('')
  const [other, setOther] = useState('')
  const [waiting, setWaiting] = useState(false)
  const bad = useRef<HTMLButtonElement>(null)
  const clicks = useRef(0)
  const shown = rating !== undefined ? rating : own[version] ?? null
  const open = asking === version && shown === 'bad'

  useEffect(() => {
    if (note === '') return
    const timer = setTimeout(() => setNote(''), 5000)
    return () => clearTimeout(timer)
  }, [note])

  async function rate(pressed: Rating) {
    const next = shown === pressed ? null : pressed, before = shown, click = ++clicks.current
    setOwn(now => ({ ...now, [version]: next }))
    setAsking(next === 'bad' && reasons.length > 0 ? version : undefined)
    setNote('')
    try { await onRate!(next, { version }) } catch {
      if (click !== clicks.current) return
      setOwn(now => ({ ...now, [version]: before }))
      setAsking(undefined)
      setNote('Your rating was not saved.')
    }
  }

  function close() {
    setAsking(undefined)
    setOther('')
    bad.current?.focus()
  }

  async function explain(reason: string) {
    if (waiting || reason === '') return
    setWaiting(true)
    try {
      await onRate!('bad', { version, reason })
      close()
      setNote('Thank you.')
    } catch { setNote('Your reason was not sent.') } finally { setWaiting(false) }
  }

  return (
    <div className={classes('ai-actions', className)}>
      <div className="ai-actions-row">
        <Bar label="Answer">
          <CopyButton text={text} what="answer" onlyIcon />
          {onRetry && <IconButton icon="retry" label="Write a new answer" onClick={onRetry} />}
          {onRate && (
            <>
              <IconButton icon="good" label="Good answer" pressed={shown === 'good'} onClick={() => void rate('good')} />
              <IconButton
                ref={bad} icon="bad" label="Bad answer" pressed={shown === 'bad'} {...(reasons.length > 0 && { expanded: open })}
                onClick={() => void rate('bad')}
              />
            </>
          )}
          <Versions versions={versions} version={version} {...(onVersionChange && { onVersionChange })} />
        </Bar>
        <span role="status" className="ai-note">{note}</span>
      </div>
      {open && (
        <form
          className="ai-reasons" aria-labelledby={`${id}-why`}
          onSubmit={(e: FormEvent) => { e.preventDefault(); void explain(other.trim()) }}
          onKeyDown={(e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close() } }}
        >
          <p id={`${id}-why`}>What was wrong?</p>
          <button type="button" className="ai-quiet ai-only-icon ai-close" aria-label="Close" title="Close" onClick={close}><Icon name="cross" /></button>
          <div className="ai-buttons">
            {reasons.map(r => (
              <button key={r} type="button" className="ai-button" aria-disabled={waiting} onClick={() => void explain(r)}>{r}</button>
            ))}
          </div>
          <div className="ai-other">
            <input
              type="text" aria-label="Something else" placeholder="Something else" value={other} autoComplete="off"
              onChange={e => setOther(e.target.value)}
            />
            <button type="submit" className="ai-button" aria-disabled={waiting || other.trim() === ''}>Send</button>
          </div>
        </form>
      )}
    </div>
  )
}

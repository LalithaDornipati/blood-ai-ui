import { type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { classes, Icon } from './shared.tsx'

export interface ApprovalProps {
  /** What will happen, as a question: `Change export.ts?` */
  title: string
  /** The facts someone needs to decide: which file, who receives it, what it costs. */
  facts?: { label: string; value: ReactNode }[]
  /** The exact thing that will happen, such as `CodeChanges` or the text of an email. */
  children?: ReactNode
  /** Say what the button does: `Change file`. */
  allowLabel: string
  denyLabel?: string
  /** For actions that can't be undone. */
  danger?: boolean
  /**
   * A permission for later, too. Say exactly what it covers: `Always allow changes in src`.
   * It is not shown together with `danger`: what can't be undone is asked every time.
   */
  always?: { label: string; onAllow: () => void | Promise<void> }
  /** Your record of the decision. While it is `open`, the buttons are there. */
  state: 'open' | 'allowed' | 'always' | 'denied' | 'expired'
  /** The buttons wait until a returned promise is finished. */
  onAllow: () => void | Promise<void>
  onDeny: () => void | Promise<void>
  className?: string
}

const SAID = {
  allowed: 'You allowed this', always: 'You allowed this from now on', denied: 'You said no', expired: 'This request is too old. Nothing was done.',
}

/** A click this soon was meant for whatever was there before. */
const TOO_SOON = 400

/** Asks before the AI does something that matters. */
export function Approval(
  { title, facts = [], children, allowLabel, denyLabel = 'Don’t allow', danger = false, always, state, onAllow, onDeny, className }: ApprovalProps,
) {
  const id = useId()
  const shown = useRef(0)
  const outcome = useRef<HTMLParagraphElement>(null)
  const pressed = useRef(false)
  const [waiting, setWaiting] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => { shown.current = performance.now() }, [])
  // The buttons are gone after a decision. Without this, the keyboard would start over at the top.
  useEffect(() => {
    if (state !== 'open' && pressed.current) outcome.current?.focus()
  }, [state])

  async function decide(action: () => void | Promise<void>) {
    if (waiting || performance.now() - shown.current < TOO_SOON) return
    pressed.current = true
    setWaiting(true)
    setFailed(false)
    try { await action() } catch { setFailed(true) } finally { setWaiting(false) }
  }

  return (
    <section className={classes('ai-approval', state !== 'open' && 'ai-decided', className)} aria-labelledby={id}>
      <p id={id} className="ai-approval-title">{title}</p>
      {facts.length > 0 && (
        <dl>{facts.map(f => <div key={f.label}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}</dl>
      )}
      {children}
      {state === 'open' ? (
        <div className="ai-buttons">
          <button type="button" className={classes('ai-button', 'ai-main', danger && 'ai-danger')} aria-disabled={waiting} onClick={() => decide(onAllow)}>
            {allowLabel}
          </button>
          <button type="button" className="ai-button" aria-disabled={waiting} onClick={() => decide(onDeny)}>{denyLabel}</button>
          {always && !danger && (
            <button type="button" className="ai-quiet" aria-disabled={waiting} onClick={() => decide(always.onAllow)}>{always.label}</button>
          )}
          {failed && <span role="alert">That didn’t work. Nothing is confirmed yet.</span>}
        </div>
      ) : (
        <p ref={outcome} tabIndex={-1} className="ai-outcome"><Icon name={state === 'allowed' || state === 'always' ? 'check' : 'cross'} />{SAID[state]}</p>
      )}
    </section>
  )
}

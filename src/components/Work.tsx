import { useEffect, useId, useRef, useState } from 'react'
import { classes, Hidden, Icon, IconButton, Working } from './shared.tsx'

export interface PlanStep {
  /** In plain words: `Run the tests`. */
  title: string
  state: 'next' | 'now' | 'done' | 'failed' | 'skipped'
  /** Why it failed or was skipped, or what came out. */
  note?: string
}

export interface PlanProps {
  steps: PlanStep[]
  title?: string
  /** Open or closed at the start. Closed, it still shows the current step. */
  open?: boolean
  className?: string
}

const STATE = { next: 'Not started', now: 'Now', done: 'Done', failed: 'Failed', skipped: 'Skipped' }

function Mark({ state }: { state: PlanStep['state'] }) {
  if (state === 'now') return <Working />
  if (state === 'next') return <span className="ai-circle" aria-hidden="true" />
  return <Icon name={state === 'done' ? 'check' : state === 'failed' ? 'cross' : 'skip'} />
}

/** What the AI wants to do, and how far it is. */
export function Plan({ steps, title = 'Plan', open = true, className }: PlanProps) {
  if (steps.length === 0) return null
  const done = steps.filter(s => s.state === 'done').length
  const at = steps.findIndex(s => s.state === 'now')
  const failed = steps.find(s => s.state === 'failed')
  const current = steps[at] ?? failed
  return (
    <div className={classes('ai-plan', className)}>
      <details open={open}>
        <summary>
          <Icon name="open" />
          <span className="ai-plan-title">{title}</span>
          {current && <span className="ai-plan-now">{failed === current && 'Failed: '}{current.title}</span>}
          <span className="ai-time">{done} of {steps.length} done</span>
        </summary>
        <ol>
          {steps.map((step, i) => (
            <li key={i} className={`ai-${step.state}`} aria-current={step.state === 'now' ? 'step' : undefined}>
              <Mark state={step.state} />
              <span><Hidden>{STATE[step.state]}: </Hidden>{step.title}{step.note && <small>{step.note}</small>}</span>
            </li>
          ))}
        </ol>
      </details>
      {/* Not inside: a closed plan would keep it from screen readers. */}
      <span role="status" className="ai-hidden">{at >= 0 ? `Step ${at + 1} of ${steps.length}: ${steps[at]!.title}` : done === steps.length ? 'The plan is finished' : ''}</span>
    </div>
  )
}

export interface QueuedMessage { id: string | number; text: string; files?: string[] }

export interface QueueProps {
  /** In the order they will be sent. */
  items: QueuedMessage[]
  onRemove: (id: QueuedMessage['id']) => void
  /** Stops the current answer and sends this message now. */
  onSendNow?: (id: QueuedMessage['id']) => void
  /** Says when the messages are sent. */
  note?: string
  /** Called after the last message was removed. Put the keyboard into your message box here. */
  onEmpty?: () => void
  className?: string
}

/** Messages that wait until the AI has finished. */
export function Queue({ items, onRemove, onSendNow, note = 'Sent when the AI has finished.', onEmpty, className }: QueueProps) {
  const id = useId()
  const list = useRef<HTMLUListElement>(null)
  const [removed, setRemoved] = useState<number>()
  // The pressed button is gone. The keyboard moves to the message that took its place.
  useEffect(() => {
    if (removed === undefined) return
    setRemoved(undefined)
    const rows = list.current?.children
    if (rows?.length) [...rows[Math.min(removed, rows.length - 1)]!.querySelectorAll('button')].at(-1)?.focus()
    else onEmpty?.()
  }, [removed, onEmpty])
  if (items.length === 0) return null
  return (
    <section className={classes('ai-queue', className)} aria-labelledby={id}>
      <p id={id}><strong>{items.length} waiting</strong> <span className="ai-note">{note}</span></p>
      <ul ref={list}>
        {items.map((item, i) => (
          <li key={item.id}>
            <span className="ai-queue-text">{item.text || item.files?.join(', ')}</span>
            {item.text && item.files && item.files.length > 0 && (
              <span className="ai-time">{item.files.length} file{item.files.length === 1 ? '' : 's'}</span>
            )}
            {onSendNow && <button type="button" className="ai-quiet" onClick={() => onSendNow(item.id)}>Send now<Hidden>: {item.text}</Hidden></button>}
            <IconButton icon="cross" label={`Don’t send: ${item.text || 'files'}`} onClick={() => { onRemove(item.id); setRemoved(i) }} />
          </li>
        ))}
      </ul>
    </section>
  )
}

import { type ReactNode, type ToggleEvent, useEffect, useRef, useState } from 'react'
import { CodeBlock } from './Code.tsx'
import { classes, Hidden, Icon, seconds, shortTime, useElapsed, Working } from './shared.tsx'

export interface ThinkingProps {
  /** True while the AI is thinking. */
  active: boolean
  /** What it is thinking about right now, in a few words. */
  label?: string
  /** How long it took. Measured on screen if you leave it out. */
  duration?: number
  /** The details. Hidden until someone opens them. */
  children?: ReactNode
  className?: string
}

/** One quiet line while the AI thinks. It opens for details. */
export function Thinking({ active, label = 'Thinking', duration, children, className }: ThinkingProps) {
  const measured = useElapsed(active)
  const line = active ? (
    <>
      <Working /><span role="status">{label}</span>
      {measured >= 3 && <span className="ai-time" aria-hidden="true">{measured} s</span>}
    </>
  ) : <span role="status">Thought for {seconds(duration ?? measured)}</span>
  if (!children) return <div className={classes('ai-row', className)}>{line}</div>
  return (
    <details className={classes('ai-row', className)}>
      <summary>{line}<Icon name="open" /></summary>
      <div className="ai-row-body">{children}</div>
    </details>
  )
}

export interface ToolCallProps {
  /** What the AI does, in plain words: `Read export.ts`. */
  title: string
  status: 'running' | 'done' | 'failed'
  /** What the tool was given. Text, or data that is shown as JSON. */
  input?: unknown
  /** What came back. Text, or data that is shown as JSON. */
  output?: unknown
  /** What went wrong. Always visible, never hidden behind a click. */
  error?: string
  /** A short result next to the title: `3 files`. */
  result?: string
  /** How many seconds it took. Measured on screen if you leave it out. */
  duration?: number
  /** Shows a button when the step failed. Set `status` back to `running` in it. */
  onRetry?: () => void
  retryLabel?: string
  className?: string
}

const SAID = { running: 'Running', done: 'Done', failed: 'Failed' }

function Data({ title, value }: { title: string; value: unknown }) {
  const text = typeof value === 'string'
  return <CodeBlock name={title} code={text ? value : JSON.stringify(value, null, 2) ?? String(value)} language={text ? 'text' : 'json'} />
}

/** One step the AI takes with a tool. */
export function ToolCall(
  { title, status, input, output, error, result, duration, onRetry, retryLabel = 'Try again', className }: ToolCallProps,
) {
  const row = useRef<HTMLDivElement>(null)
  const retried = useRef(false)
  const running = status === 'running'
  const measured = useElapsed(running)
  const time = running ? (measured >= 3 ? measured : undefined) : duration ?? (measured >= 1 ? measured : undefined)
  // The button is gone after a click. Without this, the keyboard would start over at the top.
  useEffect(() => {
    if (status === 'failed' || !retried.current) return
    retried.current = false
    row.current?.querySelector<HTMLElement>('summary, .ai-row-line')?.focus()
  }, [status])
  const line = (
    <>
      {running ? <Working /> : <Icon name={status === 'done' ? 'check' : 'cross'} />}
      <span className="ai-row-text">
        <span>{title}</span>
        <span role="status" className="ai-result">
          {result && status === 'done' ? <><Hidden>Done: </Hidden>{result}</> : SAID[status]}
        </span>
        {time !== undefined && <span className="ai-time" aria-hidden={running || undefined}>{running ? `${time} s` : shortTime(time)}</span>}
      </span>
    </>
  )
  return (
    <div ref={row} className={classes('ai-row', 'ai-tool', `ai-${status}`, className)}>
      {input === undefined && output === undefined ? <div className="ai-row-line" tabIndex={-1}>{line}</div> : (
        <details>
          <summary>{line}<Icon name="open" /></summary>
          <div className="ai-row-body">
            {input !== undefined && <Data title="Input" value={input} />}
            {output !== undefined && <Data title="Output" value={output} />}
          </div>
        </details>
      )}
      {status === 'failed' && (error || onRetry) && (
        <div className="ai-tool-error">
          {error && <p>{error}</p>}
          {onRetry && (
            <button type="button" className="ai-button" onClick={() => { retried.current = true; onRetry() }}>
              <Icon name="retry" />{retryLabel}<Hidden>: {title}</Hidden>
            </button>
          )}
        </div>
      )}
    </div>
  )
}

export interface ToolGroupProps {
  /** The steps, in order. A single one is shown without a group. */
  calls: ToolCallProps[]
  /** The line when all steps are finished. `Used 5 tools` if you leave it out. */
  label?: string
  /** Seconds for all steps together. The sum of the steps if you leave it out and every step has one. */
  duration?: number
  className?: string
}

/** Many steps in one line. It opens by itself only when the last step failed, so that nobody misses it. */
export function ToolGroup({ calls, label, duration, className }: ToolGroupProps) {
  const [chosen, setChosen] = useState<boolean>()
  if (calls.length === 0) return null
  if (calls.length === 1) return <ToolCall {...calls[0]!} {...(className && { className })} />
  const running = calls.filter(c => c.status === 'running')
  const failed = calls.filter(c => c.status === 'failed').length
  const stuck = calls.at(-1)!.status === 'failed'
  const open = chosen ?? stuck
  const time = duration ?? (calls.every(c => c.duration !== undefined) ? calls.reduce((sum, c) => sum + c.duration!, 0) : undefined)
  const now = running.at(-1)
  return (
    <details
      className={classes('ai-row', 'ai-group', stuck && 'ai-stuck', className)} open={open}
      onToggle={(e: ToggleEvent<HTMLDetailsElement>) => { if (e.currentTarget === e.target && e.currentTarget.open !== open) setChosen(e.currentTarget.open) }}
    >
      <summary>
        {now ? <Working /> : <Icon name={stuck ? 'cross' : 'check'} />}
        <span className="ai-row-text">
          <span role="status">
            {now ? `${now.title}${running.length > 1 ? ` and ${running.length - 1} more` : ''}` : label ?? `Used ${calls.length} tools`}
            {failed > 0 && <span className="ai-count-failed">, {failed} failed</span>}
          </span>
          {!now && time !== undefined && <span className="ai-time">{shortTime(time)}</span>}
        </span>
        <Icon name="open" />
      </summary>
      <div className="ai-row-body">
        {calls.map((call, i) => (
          // Whoever presses the button wants to see what happens, so the group stays open.
          <ToolCall key={i} {...call} {...(call.onRetry && { onRetry: () => { setChosen(true); call.onRetry!() } })} />
        ))}
      </div>
    </details>
  )
}

const PROBLEMS = {
  offline: ['You are offline', 'Nothing was sent. Connect to the internet and try again.'],
  interrupted: ['The answer stopped early', 'The connection or the AI service dropped out. Everything that arrived is still here.'],
  busy: ['The AI service is busy', 'Your message was not answered. Try again in a moment.'],
  limit: ['You have reached your limit', 'Your message was not answered.'],
  tooLong: ['This chat is too long', 'Start a new chat, or send a shorter message.'],
  unknown: ['Something went wrong', 'We don’t know the reason. Your message was not answered.'],
} as const

export interface ErrorNoticeProps {
  /** Picks a title and an explanation. Both can be replaced. */
  problem?: keyof typeof PROBLEMS
  title?: string
  children?: ReactNode
  onRetry?: () => void
  retryLabel?: string
  /** Seconds until a retry makes sense. The button counts down. */
  retryIn?: number
  /** The message that was not answered, so that nobody has to type it again. */
  draft?: string
  /** Puts the draft back into the message box. */
  onEditDraft?: (draft: string) => void
  className?: string
}

/** Says what went wrong and what to do next. */
export function ErrorNotice(
  { problem = 'unknown', title, children, onRetry, retryLabel = 'Try again', retryIn = 0, draft, onEditDraft, className }: ErrorNoticeProps,
) {
  const [left, setLeft] = useState(retryIn)
  useEffect(() => {
    setLeft(retryIn)
    if (retryIn <= 0) return
    const until = performance.now() + retryIn * 1000
    const timer = setInterval(() => {
      const rest = Math.max(0, Math.ceil((until - performance.now()) / 1000))
      setLeft(rest)
      if (rest === 0) clearInterval(timer)
    }, 250)
    return () => clearInterval(timer)
  }, [retryIn])
  return (
    <div className={classes('ai-error', className)}>
      <div role="alert" className="ai-error-text">
        <Icon name="alert" />
        <p><strong>{title ?? PROBLEMS[problem][0]}</strong> <span>{children ?? PROBLEMS[problem][1]}</span></p>
      </div>
      {draft && <blockquote className="ai-draft"><Hidden>Your message: </Hidden>{draft}</blockquote>}
      {(onRetry || (draft && onEditDraft)) && (
        <div className="ai-buttons">
          {onRetry && (
            <button type="button" className="ai-button" aria-disabled={left > 0} onClick={() => { if (left <= 0) onRetry() }}>
              <Icon name="retry" />{retryLabel}{left > 0 && ` in ${left} s`}
            </button>
          )}
          {draft && onEditDraft && <button type="button" className="ai-button" onClick={() => onEditDraft(draft)}>Edit message</button>}
        </div>
      )}
    </div>
  )
}

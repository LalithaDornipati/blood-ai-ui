import { type ReactNode, useState } from 'react'
import type { Answer, AnswerPart, ToolPart } from '../stream/answer.ts'
import { ErrorNotice, Thinking, type ToolCallProps, ToolGroup } from './Activity.tsx'
import { Approval, type ApprovalProps } from './Approval.tsx'
import { CodeBlock } from './Code.tsx'
import { MessageActions, type MessageActionsProps } from './MessageActions.tsx'
import { classes } from './shared.tsx'
import { Sources } from './Sources.tsx'
import { StreamingAnswer, type StreamingAnswerProps } from './StreamingAnswer.tsx'

export interface AssistantProps extends Pick<StreamingAnswerProps, 'format' | 'components' | 'renderCode' | 'renderMath' | 'expressions' | 'topHeading' | 'smart'> {
  /** From `useChat` or `readAnswer`. */
  answer: Answer
  /** What a tool does, in plain words: `Read export.ts`. Without it, its name is made readable. */
  toolTitle?: (tool: ToolPart) => string | undefined
  /** How to ask before a tool runs: the question, the facts and what the button says. */
  approval?: (tool: ToolPart) => Partial<Pick<ApprovalProps, 'title' | 'facts' | 'children' | 'allowLabel' | 'denyLabel' | 'danger'>> | undefined
  /** Tells your server about a decision. The buttons wait until a returned promise is finished. */
  onDecide?: (tool: ToolPart, allowed: boolean) => void | Promise<void>
  onRetry?: () => void
  onRate?: MessageActionsProps['onRate']
  className?: string
}

/** `read_file` and `readFile` become `Read file`. */
export function readable(name: string): string {
  const words = name.replace(/^mcp__/, '').replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/[_\-.\s]+/g, ' ').trim().toLowerCase()
  return words ? words[0]!.toUpperCase() + words.slice(1) : 'Tool'
}

const isShort = (value: unknown) => ['string', 'number', 'boolean'].includes(typeof value) && String(value).length <= 120 && !String(value).includes('\n')

function titleOf(tool: ToolPart, own?: AssistantProps['toolTitle']): string {
  const name = tool.title ?? readable(tool.name)
  const texts = tool.input && typeof tool.input === 'object' ? Object.values(tool.input).filter(v => typeof v === 'string') : []
  // One short text says what it is about, such as the words of a search.
  return own?.(tool) ?? (texts.length === 1 && isShort(texts[0]) && texts[0]!.length <= 60 ? `${name}: ${texts[0]}` : name)
}

/** Shows the whole input, because nobody can agree to something they can't see. */
function detailsOf(tool: ToolPart): Pick<ApprovalProps, 'facts' | 'children'> {
  const { input } = tool
  if (input === undefined) return { children: <p>The AI gave no details.</p> }
  const pairs = typeof input === 'object' && input !== null && !Array.isArray(input) ? Object.entries(input) : undefined
  return pairs && pairs.length <= 8 && pairs.every(([, value]) => isShort(value))
    ? { facts: pairs.map(([label, value]) => ({ label: readable(label), value: String(value) })) }
    : { children: <CodeBlock name="Details" code={typeof input === 'string' ? input : JSON.stringify(input, null, 2)} language="json" /> }
}

type Group = Exclude<AnswerPart, ToolPart> | { type: 'tools'; tools: ToolPart[] } | (ToolPart & { approval: NonNullable<ToolPart['approval']> })

/** Tools that follow each other share one line. One that asks stands alone. */
function grouped(parts: AnswerPart[]): Group[] {
  const out: Group[] = []
  for (const part of parts) {
    if (part.type !== 'tool') { out.push(part); continue }
    if (part.approval) out.push(part as Group)
    if (part.approval && (part.status === 'asking' || part.status === 'denied')) continue
    const last = out.at(-1)
    if (last?.type === 'tools') last.tools.push(part)
    else out.push({ type: 'tools', tools: [part] })
  }
  return out
}

const ENDS = {
  length: 'The answer is cut off, because it reached the longest length.',
  refused: 'The AI did not want to answer this.',
  paused: 'The AI paused before it was finished.',
}

/** One answer with everything that belongs to it: thinking, tools, questions, text, sources and errors. */
export function Assistant({
  answer, format, components, renderCode, renderMath, expressions = false, topHeading, smart = true, toolTitle, approval, onDecide, onRetry, onRate, className,
}: AssistantProps) {
  const [decided, setDecided] = useState<Record<string, boolean>>({})
  const { parts, sources, state, end, problem } = answer
  const live = state === 'waiting' || state === 'writing'
  const last = parts.at(-1)
  const text = parts.flatMap(p => (p.type === 'text' ? [p.text] : [])).join('\n\n')

  function draw(group: Group, key: number): ReactNode {
    switch (group.type) {
      case 'thinking':
        return <Thinking key={key} active={group.active}>{group.text && (group.active ? <p className="ai-plain">{group.text}</p> : <StreamingAnswer text={group.text} />)}</Thinking>
      case 'text':
        return (
          <StreamingAnswer
            key={key} text={group.text} streaming={live && group === last} smart={smart} expressions={expressions} sources={sources}
            {...(format && { format })} {...(components && { components })} {...(renderCode && { renderCode })} {...(renderMath && { renderMath })}
            {...(topHeading && { topHeading })}
          />
        )
      case 'tools':
        return (
          <ToolGroup
            key={key}
            calls={group.tools.map((tool): ToolCallProps => ({
              title: titleOf(tool, toolTitle),
              status: tool.status === 'done' ? 'done' : tool.status === 'failed' ? 'failed' : 'running',
              ...(tool.input !== undefined && { input: tool.input }), ...(tool.output !== undefined && { output: tool.output }), ...(tool.error && { error: tool.error }),
            }))}
          />
        )
      case 'tool': {
        const { id, state: said, reason } = group.approval, own = approval?.(group)
        const decide = async (allowed: boolean) => { await onDecide?.(group, allowed); setDecided(all => ({ ...all, [id]: allowed })) }
        return (
          <Approval
            key={key} title={`Allow “${group.title ?? readable(group.name)}”?`} allowLabel="Allow" {...detailsOf(group)} {...own}
            state={said === 'open' && id in decided ? (decided[id] ? 'allowed' : 'denied') : said}
            onAllow={() => decide(true)} onDeny={() => decide(false)}
          >
            {(own?.children ?? detailsOf(group).children)}{reason && <p>{reason}</p>}
          </Approval>
        )
      }
    }
  }

  const groups = grouped(parts)
  // Between two steps nothing else on the page would show that the AI is still at work.
  const quiet = live && (!last || (last.type === 'tool' && (last.status === 'done' || last.status === 'failed' || last.status === 'denied')))
  const note = end && end in ENDS ? ENDS[end as keyof typeof ENDS] : state === 'stopped' ? 'You stopped the answer here.' : undefined
  return (
    <div className={classes('ai-assistant', className)}>
      {groups.map(draw)}
      {quiet && <Thinking active />}
      {state === 'done' && end === 'finished' && !text && <p className="ai-note">The AI sent no text.</p>}
      {note && <p className="ai-note">{note}</p>}
      {problem && (
        <ErrorNotice problem={problem.kind} {...(problem.retryIn && { retryIn: problem.retryIn })} {...(onRetry && { onRetry })} />
      )}
      {!live && sources.length > 0 && <Sources items={sources} />}
      {(state === 'done' || state === 'stopped') && end !== 'tools' && text && (
        <MessageActions text={text} {...(onRetry && { onRetry })} {...(onRate && { onRate })} />
      )}
    </div>
  )
}

import '@fontsource-variable/hanken-grotesk'
import '../src/styles.css'
import './demo.css'
import { StrictMode, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ErrorNotice, loadEngine, MessageActions, PromptBox, StreamingAnswer, Thinking, useFollow, UserMessage } from '../src/index.ts'
import { type Format, lines, type Moment, type Problem, type Question, type Service, type Turn } from './wire.ts'
import { parts } from './parts.tsx'

interface Exchange {
  id: number
  question: string
  format: Format
  thinking?: 'now' | 'over'
  thoughts: string
  answer: string
  pieces: number
  state: 'waiting' | 'writing' | 'done' | 'stopped' | 'failed'
  end?: { why: string; model: string; tokens: number }
  problem?: { kind: Problem; message: string; wait?: number }
}

loadEngine().catch(() => { /* The page still works with plain text. */ })

const EXAMPLES = [
  'Compare SQLite, PostgreSQL and DuckDB in a table. Then show how to open a SQLite file in Python.',
  'Explain time zones to me and quiz me on them.',
  'Give me a packing list for a rainy weekend, with open tasks and sub-points.',
]

function Chat() {
  const [talk, setTalk] = useState<Exchange[]>([])
  const [service, setService] = useState<Service>('claude')
  const [format, setFormat] = useState<Format>('markdown')
  const run = useRef<AbortController>(undefined)
  const next = useRef(1)
  const { box, content, following, follow } = useFollow({ show: 'question' })
  const busy = talk.some(e => e.state === 'waiting' || e.state === 'writing')
  useEffect(() => () => run.current?.abort(), [])

  async function send(question: string, before = talk) {
    const id = next.current++
    const change = (to: (now: Exchange) => Exchange) => setTalk(all => all.map(e => (e.id === id ? to(e) : e)))
    const over = (now: Exchange): Exchange => (now.thinking ? { ...now, thinking: 'over' } : now)
    setTalk([...before, { id, question, format, thoughts: '', answer: '', pieces: 0, state: 'waiting' }])
    follow()
    const control = new AbortController()
    run.current = control
    const turns: Turn[] = before.filter(e => e.answer).flatMap(e => [{ role: 'user', text: e.question }, { role: 'assistant', text: e.answer }])
    try {
      const response = await fetch('/api/ask', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal: control.signal,
        body: JSON.stringify({ service, format, turns: [...turns, { role: 'user', text: question }] } satisfies Question),
      })
      if (!response.ok) throw new Error(String(response.status))
      let ended = false
      for await (const line of lines(response.body!)) {
        const moment = JSON.parse(line) as Moment
        if ('thought' in moment) change(now => ({ ...now, thinking: 'now', thoughts: now.thoughts + moment.thought }))
        if ('text' in moment) change(now => ({ ...over(now), state: 'writing', answer: now.answer + moment.text, pieces: now.pieces + 1 }))
        if ('end' in moment) { ended = true; change(now => ({ ...over(now), state: 'done', end: { why: moment.end, model: moment.model, tokens: moment.tokens } })) }
        if ('problem' in moment) { ended = true; change(now => ({ ...over(now), state: 'failed', problem: { kind: now.answer ? 'interrupted' : moment.problem, message: moment.message, ...(moment.wait && { wait: moment.wait }) } })) }
      }
      if (!ended) throw new Error('The answer has no end.')
    } catch {
      if (control.signal.aborted) change(now => ({ ...over(now), state: 'stopped' }))
      else change(now => ({ ...over(now), state: 'failed', problem: { kind: now.answer ? 'interrupted' : navigator.onLine ? 'unknown' : 'offline', message: 'The connection dropped.' } }))
    }
  }

  return (
    <>
      <div className="scroll" ref={box}>
        <div className="talk" ref={content} role="log" aria-label="Chat" aria-live="off">
          {talk.length === 0 && (
            <div className="start small">
              <h2>Ask a real AI.</h2>
              <p>Every answer comes live from the AI you pick below.</p>
              <div className="examples">{EXAMPLES.map(text => <button key={text} type="button" className="ask-next" onClick={() => send(text)}>{text}</button>)}</div>
            </div>
          )}
          {talk.flatMap((e, i) => [
            <UserMessage key={`${e.id}-question`} text={e.question} {...(!busy && { editNote: 'This message and everything after it is replaced.', onEdit: (text: string) => { void send(text, talk.slice(0, i)) } })} />,
            <div key={e.id} className="reply">
              {(e.thinking || e.state === 'waiting') && (
                <Thinking active={e.thinking === 'now' || e.state === 'waiting'}>{e.thoughts && <p>{e.thoughts}</p>}</Thinking>
              )}
              {e.answer && <StreamingAnswer text={e.answer} format={e.format} components={parts} streaming={e.state === 'writing'} />}
              {e.state === 'stopped' && <p className="stopped">You stopped the answer here.</p>}
              {e.end?.why === 'max_tokens' && <p className="stopped">The answer is cut off, because it reached the longest length.</p>}
              {e.end?.why === 'refusal' && <p className="stopped">The AI did not want to answer this.</p>}
              {e.problem && (
                <ErrorNotice
                  problem={e.problem.kind} {...(['unknown', 'limit'].includes(e.problem.kind) && { children: e.problem.message })} {...(e.problem.wait && { retryIn: e.problem.wait })}
                  {...(!busy && { onRetry: () => { void send(e.question, talk.slice(0, i)) } })}
                />
              )}
              {e.state === 'done' && <MessageActions text={e.answer} {...(!busy && i === talk.length - 1 && { onRetry: () => { void send(e.question, talk.slice(0, i)) } })} />}
              {e.end && <p className="facts">{e.end.model}, {e.end.tokens} tokens in {e.pieces} pieces</p>}
            </div>,
          ])}
        </div>
      </div>
      <div className="write">
        {!following && <button type="button" className="to-end" onClick={follow}>Go to the newest</button>}
        <PromptBox busy={busy} onSend={({ text }) => { void send(text) }} onStop={() => run.current?.abort()} />
        <div className="note pick">
          <label>AI <select value={service} onChange={e => setService(e.target.value as Service)}>
            <option value="claude">Claude, over the internet</option><option value="local">Molmo 3, on this computer</option>
          </select></label>
          <label>Writes <select value={format} onChange={e => setFormat(e.target.value as Format)}>
            <option value="markdown">Markdown</option><option value="jsx">JSX</option>
          </select></label>
        </div>
      </div>
    </>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode><header><h1>blood-ai-ui, live</h1></header><main><Chat /></main></StrictMode>,
)

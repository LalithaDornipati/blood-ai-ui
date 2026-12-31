import '@fontsource-variable/hanken-grotesk'
import '../src/styles.css'
import './demo.css'
import { StrictMode, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Approval, CodeChanges, ErrorNotice, MessageActions, Plan, PromptBox, Queue, Sources, StreamingAnswer, Thinking, ToolGroup, UserMessage,
  loadEngine, useFollow, type Message, type PlanStep, type QueuedMessage, type ToolCallProps,
} from '../src/index.ts'
import * as story from './story.ts'

/** A question and everything that came after it. */
/** A component of this page. The AI puts it into an answer with `<Bytes hex={['EF', …]} mark={3} />`. */
function Bytes({ hex, mark }: { hex: string[]; mark: number }) {
  return (
    <figure className="bytes">
      <ol>
        {hex.map((byte, i) => (
          <li key={i} className={i < mark ? 'mark' : ''}><code>{byte}</code>{i >= mark && <> <span>{String.fromCharCode(parseInt(byte, 16))}</span></>}</li>
        ))}
      </ol>
      <figcaption>The first {mark} bytes are the mark{hex.length > mark ? '. Then the text begins' : ''}.</figcaption>
    </figure>
  )
}
const components = { Bytes }

interface Branch { text: string; rest: Item[]; plan: PlanStep[] }

type Body =
  | { kind: 'user'; files: string[]; branches: Branch[]; at: number }
  | { kind: 'thinking'; active: boolean }
  | { kind: 'tools'; calls: ToolCallProps[]; retry: boolean }
  | { kind: 'answer'; texts: string[]; at: number; streaming: boolean; stopped: boolean; done: boolean; cited: boolean; again?: string }
  | { kind: 'approval'; about: 'export' | 'test'; state: 'open' | 'allowed' | 'always' | 'denied' | 'expired' }
  | { kind: 'cut'; answer: number; over: boolean }
  | { kind: 'suggest' }
type Item = Body & { id: number }
type Wait = (ms: number) => Promise<void>

/** Does the AI need a decision or a click before it can go on? */
const waits = (item: Item) =>
  (item.kind === 'approval' && item.state === 'open') || (item.kind === 'tools' && item.retry) || (item.kind === 'cut' && !item.over)

/** Takes away buttons that no longer lead anywhere. */
const close = (item: Item): Item =>
  item.kind === 'approval' && item.state === 'open' ? { ...item, state: 'expired' }
  : item.kind === 'tools' ? { ...item, retry: false }
  : item.kind === 'cut' ? { ...item, over: true }
  : item

loadEngine().catch(() => { /* The page still works with plain text. */ })

/** Cuts a text into small uneven pieces, the way answers arrive. */
function piecesOf(text: string): string[] {
  const letters = [...text], out: string[] = []
  for (let i = 0, k = 0; i < letters.length; k++) {
    const size = 2 + (k * 7) % 6
    out.push(letters.slice(i, i + size).join(''))
    i += size
  }
  return out
}

function Chat({ onRestart }: { onRestart: () => void }) {
  const [items, setItems] = useState<Item[]>([])
  const [phase, setPhase] = useState<'idle' | 'busy' | 'stopped'>('idle')
  const [plan, setPlan] = useState<PlanStep[]>([])
  const [queue, setQueue] = useState<QueuedMessage[]>([])
  const [always, setAlways] = useState(false)
  const [show, setShow] = useState<'end' | 'question'>('end')
  const next = useRef(1)
  const run = useRef<AbortController>(undefined)
  const ended = useRef(Promise.resolve())
  const field = useRef<HTMLTextAreaElement>(null)
  const { box, content, following, follow } = useFollow({ show })
  const busy = phase === 'busy'
  const asking = items.some(waits)
  useEffect(() => () => run.current?.abort(), [])

  function add(item: Body): number {
    const id = next.current++
    setItems(now => [...now, { ...item, id }])
    return id
  }
  const change = (id: number, to: (item: Item) => Item) => setItems(now => now.map(item => (item.id === id ? to(item) : item)))
  const step = (at: number, state: PlanStep['state'], note?: string) =>
    setPlan(now => now.map((s, i) => (i === at ? { title: s.title, state, ...(note && { note }) } : s)))

  /** Runs a part of the story until it ends or someone presses stop. Only one part runs at a time. */
  function play(part: (wait: Wait) => Promise<void>) {
    run.current?.abort()
    const control = new AbortController()
    run.current = control
    setPhase('busy')
    ended.current = ended.current.then(() => perform(part, control))
  }

  async function perform(part: (wait: Wait) => Promise<void>, control: AbortController) {
    const wait = (ms: number) => new Promise<void>((done, stop) => {
      control.signal.throwIfAborted()
      const timer = setTimeout(done, ms)
      control.signal.addEventListener('abort', () => { clearTimeout(timer); stop(control.signal.reason) }, { once: true })
    })
    let to: 'idle' | 'stopped' = 'idle'
    try { await part(wait) } catch (error) {
      if (!control.signal.aborted) throw error
      to = 'stopped'
      setItems(now => now.map((item): Item =>
        item.kind === 'answer' && item.streaming ? { ...item, streaming: false, stopped: true }
        : item.kind === 'thinking' ? { ...item, active: false }
        : item.kind === 'tools' ? { ...item, calls: item.calls.map(c => (c.status === 'running' ? { ...c, status: 'failed', error: 'You stopped it.' } : c)) }
        : item))
      setPlan(now => now.map(s => (s.state === 'now' ? { ...s, state: 'failed', note: 'You stopped it.' } : s)))
    } finally { if (run.current === control) setPhase(to) }
  }

  /** Writes `text` into an answer, from the letter where it stopped. */
  async function grow(wait: Wait, id: number, text: string, from = 0, until = Infinity) {
    let shown = text.slice(0, from)
    for (const piece of piecesOf(text.slice(from))) {
      if (shown.length > until) return shown.length
      await wait(18)
      shown += piece
      const now = shown
      change(id, item => (item.kind === 'answer' ? { ...item, texts: item.texts.with(item.at, now) } : item))
    }
    return shown.length
  }
  const finish = (id: number, done = true) => change(id, item => (item.kind === 'answer' ? { ...item, streaming: false, done } : item))

  async function write(wait: Wait, text: string, more: { cited?: boolean; again?: string } = {}) {
    const id = add({ kind: 'answer', texts: [''], at: 0, streaming: true, stopped: false, done: false, cited: false, ...more })
    await grow(wait, id, text)
    finish(id)
  }

  type Call = [ms: number, start: Omit<ToolCallProps, 'status'>, end: Partial<ToolCallProps>]
  async function tools(wait: Wait, calls: Call[], id = add({ kind: 'tools', calls: [], retry: false }), keep: ToolCallProps[] = []) {
    const list = [...keep]
    const draw = () => { const now = [...list]; change(id, item => (item.kind === 'tools' ? { ...item, calls: now } : item)) }
    for (const [ms, start, end] of calls) {
      list.push({ ...start, status: 'running' })
      draw()
      await wait(ms)
      list[list.length - 1] = { ...start, status: 'done', duration: ms / 1000, ...end }
      draw()
    }
    return id
  }

  async function answer(wait: Wait, text: string) {
    if (text === story.CHECK) {
      await wait(500)
      await write(wait, story.CHECK_ANSWER, { again: story.CHECK_AGAIN })
      return
    }
    if (text !== story.QUESTION) {
      await wait(400)
      await write(wait, story.UNKNOWN)
      add({ kind: 'suggest' })
      return
    }
    const thought = add({ kind: 'thinking', active: true })
    await wait(2400)
    change(thought, item => ({ ...item, active: false }) as Item)
    setPlan(story.PLAN.map((title, i) => ({ title, state: i === 0 ? 'now' : 'next' })))
    await tools(wait, [
      [700, { title: 'Look for “text/csv”', input: 'text/csv' }, { result: '1 file', output: 'src/export.ts:3' }],
      [1100, { title: 'Read src/export.ts', input: { path: 'src/export.ts' } }, { result: '8 lines', output: story.BEFORE }],
      [900, { title: 'Read test/export.test.ts', input: { path: 'test/export.test.ts' } }, { result: '4 tests' }],
    ])
    await write(wait, story.CAUSE, { cited: true })
    step(0, 'done')
    step(1, 'now')
    await wait(500)
    if (always) return changeExport(wait)
    add({ kind: 'approval', about: 'export', state: 'open' })
  }

  const TESTS = { title: 'Run the tests', input: 'npx vitest run export' }

  function decide(id: number, about: 'export' | 'test', state: 'allowed' | 'always' | 'denied') {
    change(id, item => ({ ...item, state }) as Item)
    if (state === 'always') setAlways(true)
    play(async wait => {
      if (state === 'denied') {
        setPlan(now => now.map(s => (s.state === 'done' ? s : { ...s, state: 'skipped' })))
        await wait(400)
        await write(wait, about === 'export' ? story.DENIED : story.DENIED_TEST)
        return
      }
      if (about === 'test') return updateTest(wait)
      await changeExport(wait)
    })
  }

  async function changeExport(wait: Wait) {
    const done: ToolCallProps = { title: 'Change src/export.ts', status: 'done', result: '4 lines', duration: 0.7 }
    const id = await tools(wait, [[700, { title: done.title }, done]])
    step(1, 'done')
    step(2, 'now')
    const error = 'The tests did not start, because the network was too slow.'
    await tools(wait, [[1800, TESTS, { status: 'failed', output: story.NO_START, error }]], id, [done])
    change(id, item => ({ ...item, retry: true }) as Item)
  }

  function runAgain(id: number, calls: ToolCallProps[]) {
    change(id, item => ({ ...item, retry: false }) as Item)
    play(async wait => {
      await tools(wait, [[1500, TESTS, { status: 'failed', output: story.TEST_OUTPUT, error: '1 of 4 tests failed: starts with the header row.' }]], id, calls.slice(0, -1))
      step(2, 'done', 'One test needs an update.')
      step(3, 'now')
      await wait(400)
      // The connection drops in the middle of the answer.
      const cut = add({ kind: 'answer', texts: [''], at: 0, streaming: true, stopped: false, done: false, cited: false })
      await grow(wait, cut, story.RESULT, 0, 110)
      finish(cut, false)
      add({ kind: 'cut', answer: cut, over: false })
    })
  }

  function goOn(id: number, cut: number) {
    const broken = items.find(item => item.id === cut)
    const from = broken?.kind === 'answer' ? broken.texts[broken.at]!.length : 0
    setItems(now => now.filter(item => item.id !== id).map(item => (item.id === cut ? { ...item, streaming: true } as Item : item)))
    field.current?.focus()
    play(async wait => {
      await wait(500)
      await grow(wait, cut, story.RESULT, from)
      finish(cut)
      await wait(400)
      if (always) return updateTest(wait)
      add({ kind: 'approval', about: 'test', state: 'open' })
    })
  }

  async function updateTest(wait: Wait) {
    await tools(wait, [
      [600, { title: 'Change test/export.test.ts' }, { result: '4 lines' }],
      [1500, TESTS, { result: '4 passed', output: story.TEST_PASSED }],
    ])
    step(3, 'done')
    await wait(300)
    await write(wait, story.FINAL, { again: story.FINAL_AGAIN })
  }

  /** A new version of an answer. The old one stays. */
  function again(id: number, text: string) {
    change(id, item => (item.kind === 'answer' ? { ...item, texts: [...item.texts, ''], at: item.texts.length, streaming: true } : item))
    play(async wait => { await wait(500); await grow(wait, id, text); finish(id) })
  }

  function ask(text: string, files: string[]) {
    setItems(now => now.map(close))
    add({ kind: 'user', files, branches: [{ text, rest: [], plan: [] }], at: 0 })
    setPlan([])
    // A long answer is easier to read when it stands still. The other one needs decisions, so the end stays in view.
    setShow(text === story.CHECK ? 'question' : 'end')
    follow()
    play(wait => answer(wait, text))
  }

  function send({ text, files }: Message) {
    const names = files.map(f => f.name)
    if (busy || asking) setQueue(now => [...now, { id: next.current++, text, files: names }])
    else ask(text, names)
  }

  function sendNow(id: QueuedMessage['id']) {
    const message = queue.find(m => m.id === id)!
    setQueue(queue.filter(m => m.id !== id))
    ask(message.text, message.files ?? [])
    field.current?.focus()
  }

  // The next message in the queue starts when nothing else is going on, after a moment to see the end of the answer.
  useEffect(() => {
    if (phase !== 'idle' || asking || queue.length === 0) return
    const timer = setTimeout(() => {
      setQueue(queue.slice(1))
      ask(queue[0]!.text, queue[0]!.files ?? [])
    }, 1500)
    return () => clearTimeout(timer)
  }, [phase, asking, queue])

  /** Keeps what is on screen after message `i` in its version, and shows another version. */
  function turnTo(i: number, to: number, text?: string) {
    const user = items[i]!
    if (user.kind !== 'user') return
    const kept = user.branches.with(user.at, { ...user.branches[user.at]!, rest: items.slice(i + 1).map(close), plan })
    const branches = text === undefined ? kept : [...kept, { text, rest: [], plan: [] }]
    const branch = branches[to]!
    setItems([...items.slice(0, i), { ...user, branches, at: to }, ...branch.rest])
    setPlan(branch.plan)
    if (text !== undefined) {
      setShow(text === story.CHECK ? 'question' : 'end')
      play(wait => answer(wait, text))
    }
  }

  const button = (text: string, label: string) => <button type="button" className="ask" onClick={() => send({ text, files: [] })}>{label}</button>
  const texts = items.flatMap(item => (item.kind === 'user' ? [item.branches[item.at]!.text] : []))
  const canAskCheck = texts.includes(story.QUESTION) && !texts.includes(story.CHECK) && !queue.some(m => m.text === story.CHECK)

  return (
    <>
      <div className="scroll" ref={box}>
        <div className="talk" ref={content} role="log" aria-label="Chat" aria-live="off">
          {items.length === 0 && (
            <div className="start">
              <h2><span className="broken">MÃ¼ller</span> should be Müller.</h2>
              <p>Watch an AI find out why Excel breaks the name and fix it. It asks before it changes anything.</p>
              {button(story.QUESTION, 'Ask the AI why')}
            </div>
          )}
          {items.map((item, i) => {
            switch (item.kind) {
              case 'user':
                return (
                  <UserMessage
                    key={item.id} text={item.branches[item.at]!.text} files={item.files}
                    {...(!busy && { onEdit: text => turnTo(i, item.branches.length, text), onVersionChange: to => turnTo(i, to) })}
                    versions={item.branches.length} version={item.at}
                  />
                )
              case 'thinking':
                return (
                  <Thinking key={item.id} active={item.active} label="Thinking about the characters">
                    <ul className="thoughts">{story.THOUGHTS.map(t => <li key={t}>{t}</li>)}</ul>
                  </Thinking>
                )
              case 'tools': {
                const calls = item.retry ? item.calls.with(-1, { ...item.calls.at(-1)!, onRetry: () => runAgain(item.id, item.calls) }) : item.calls
                return <ToolGroup key={item.id} calls={calls} />
              }
              case 'answer': {
                const last = i === items.length - 1
                return (
                  <div key={item.id} className="reply">
                    <StreamingAnswer
                      text={item.texts[item.at]!} streaming={item.streaming} components={components}
                      format={item.texts[item.at]!.startsWith('<') ? 'jsx' : 'markdown'} {...(item.cited && { sources: story.SOURCES })} />
                    {item.stopped && <p className="stopped">You stopped the answer here.</p>}
                    {item.cited && item.done && <Sources items={story.SOURCES} />}
                    {item.done && !item.streaming && (
                      <MessageActions
                        text={item.texts[item.at]!} onRate={() => { /* A real app saves it. */ }}
                        {...(last && !busy && item.again && { onRetry: () => again(item.id, item.again!) })}
                        versions={item.texts.length} version={item.at}
                        onVersionChange={at => change(item.id, now => ({ ...now, at }) as Item)}
                      />
                    )}
                  </div>
                )
              }
              case 'approval': {
                const file = item.about === 'export' ? 'src/export.ts' : 'test/export.test.ts'
                return (
                  <Approval
                    key={item.id} title={`Change ${file}?`} state={item.state} allowLabel="Change file"
                    facts={[{ label: 'What happens', value: 'The file is overwritten. Nothing is sent or published.' }]}
                    onAllow={() => decide(item.id, item.about, 'allowed')} onDeny={() => decide(item.id, item.about, 'denied')}
                    {...(item.about === 'export' && { always: { label: 'Always allow file changes in this chat', onAllow: () => decide(item.id, item.about, 'always') } })}
                  >
                    {item.about === 'export'
                      ? <CodeChanges before={story.BEFORE} after={story.AFTER} name={file} />
                      : <CodeChanges before={story.TEST_BEFORE} after={story.TEST_AFTER} name={file} />}
                  </Approval>
                )
              }
              case 'cut':
                return <ErrorNotice key={item.id} problem="interrupted" retryLabel="Continue the answer" {...(!item.over && { onRetry: () => goOn(item.id, item.answer) })} />
              case 'suggest': return <div key={item.id}>{button(story.QUESTION, 'Ask the first question')}</div>
            }
          })}
        </div>
      </div>
      <div className="write">
        {!following && <button type="button" className="to-end" onClick={follow}>Go to the newest</button>}
        <Plan steps={plan} open={false} />
        <Queue
          items={queue} onRemove={id => setQueue(queue.filter(m => m.id !== id))} onSendNow={sendNow} onEmpty={() => field.current?.focus()}
          {...(phase === 'stopped' && { note: 'Not sent, because you stopped the answer.' })}
        />
        {canAskCheck && <button type="button" className="ask-next" onClick={() => send({ text: story.CHECK, files: [] })}>Ask next: {story.CHECK}</button>}
        <PromptBox
          ref={field} busy={busy} queue onSend={send} onStop={() => run.current?.abort()}
          files={{ accept: 'image/*,.csv,.txt,.pdf', most: 5, largest: 10_000_000 }}
        />
        <p className="note">
          Scripted demo. Nothing you write leaves this page.
          {items.length > 0 && <> <button type="button" onClick={onRestart}>Start over</button></>}
        </p>
      </div>
    </>
  )
}

const ACCENTS = [['Petrol', '#0f6b75'], ['Blood red', '#a3203a'], ['Moss', '#4b6b1f'], ['Plum', '#7a2f78']] as const

function Look() {
  const [accent, setAccent] = useState<string>(ACCENTS[0][1])
  const [scheme, setScheme] = useState(() => document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')!.content)
  function paint(next: string) {
    setAccent(next)
    document.documentElement.style.setProperty('--ai-accent', next)
  }
  function light(next: string) {
    setScheme(next)
    document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')!.content = next
    try {
      if (next === 'light dark') localStorage.removeItem('color-scheme')
      else localStorage.setItem('color-scheme', next)
    } catch { /* It works for this visit. */ }
  }
  return (
    <div className="look">
      <fieldset>
        <legend className="ai-hidden">Accent colour</legend>
        {ACCENTS.map(([name, colour]) => (
          <label key={name} title={name} className="swatch">
            <input type="radio" name="accent" checked={accent === colour} onChange={() => paint(colour)} />
            <span style={{ background: colour }} /><span className="ai-hidden">{name}</span>
          </label>
        ))}
      </fieldset>
      <label className="scheme">
        <span className="ai-hidden">Light or dark</span>
        <select value={scheme} onChange={e => light(e.target.value)}>
          <option value="light dark">System</option><option value="light">Light</option><option value="dark">Dark</option>
        </select>
      </label>
    </div>
  )
}

function App() {
  const [turn, setTurn] = useState(0)
  return (
    <>
      <header><h1>blood-ai-ui</h1><Look /></header>
      <main><Chat key={turn} onRestart={() => setTurn(turn + 1)} /></main>
    </>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)

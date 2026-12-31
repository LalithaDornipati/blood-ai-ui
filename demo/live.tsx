import '@fontsource-variable/hanken-grotesk'
import '../src/styles.css'
import './demo.css'
import { StrictMode, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { type Answer, Assistant, loadEngine, PromptBox, type ToolPart, useChat, useFollow, UserMessage } from '../src/index.ts'
import type { Decision, Format, Question, Said, Service } from './wire.ts'
import { parts } from './parts.tsx'

loadEngine().catch(() => { /* The page still works with plain text. */ })

const EXAMPLES = [
  'How do I make an SSH key on a Mac? Step by step.',
  'Show me a patch that fixes this line of src/sum.js: for (let i = 0; i <= list.length; i++)',
  'Explain time zones to me and quiz me on them.',
]
/** Only Claude has the tools of the café. */
const WITH_TOOLS = ['Which month was the best for the café? Show me all of them in a table.', 'Raise the price of the flat white to 4.20 euros.']

const post = (path: string, body: Question | Decision, signal?: AbortSignal) =>
  fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), ...(signal && { signal }) })

const textOf = (answer: Answer) => answer.parts.flatMap(p => (p.type === 'text' ? [p.text] : [])).join('\n\n')

const euros = new Intl.NumberFormat('en', { style: 'currency', currency: 'EUR' })

/** Without this, the page shows the name and the input of the tool as they are. */
function approval(tool: ToolPart) {
  if (tool.name !== 'set_price') return undefined
  const { product, price_eur } = tool.input as { product: string; price_eur: number }
  return { title: `Change the price of “${product}”?`, facts: [{ label: 'New price', value: euros.format(price_eur) }], allowLabel: 'Change price' }
}

async function onDecide(tool: ToolPart, allowed: boolean) {
  const answer = await post('/api/decide', { id: tool.approval!.id, allowed })
  if (!answer.ok) throw new Error(`The server answered with ${answer.status}.`)
}

function Chat() {
  const [service, setService] = useState<Service>('claude')
  const [format, setFormat] = useState<Format>('markdown')
  const formats = useRef<Format[]>([])
  const { box, content, following, follow } = useFollow({ show: 'question' })
  const chat = useChat(({ text, turns, signal }) => {
    formats.current[turns.length] = format
    const before = turns.filter(t => textOf(t.answer)).flatMap((t): Said[] => [{ role: 'user', text: t.question }, { role: 'assistant', text: textOf(t.answer) }])
    return post('/api/ask', { service, format, turns: [...before, { role: 'user', text }] }, signal)
  })
  const send = (text: string, at?: number) => { void chat.send(text, at); follow() }

  return (
    <>
      <div className="scroll" ref={box}>
        <div className="talk" ref={content} role="log" aria-label="Chat" aria-live="off">
          {chat.turns.length === 0 && (
            <div className="start small">
              <h2>Ask a real AI.</h2>
              <p>Every answer comes live from the AI you pick below.{service === 'claude' && ' Claude also has tools for an invented café.'}</p>
              <div className="examples">
                {[...(service === 'claude' ? WITH_TOOLS : []), ...EXAMPLES].map(text => <button key={text} type="button" className="ask-next" onClick={() => send(text)}>{text}</button>)}
              </div>
            </div>
          )}
          {chat.turns.flatMap(({ id, question, answer }, i) => [
            <UserMessage key={`${id}-question`} text={question} {...(!chat.busy && { editNote: 'This message and everything after it is replaced.', onEdit: (text: string) => send(text, i) })} />,
            <div key={id} className="reply">
              <Assistant
                answer={answer} format={formats.current[i] ?? 'markdown'} components={parts} approval={approval} onDecide={onDecide}
                {...(!chat.busy && i === chat.turns.length - 1 && { onRetry: () => send(question, i) })}
              />
              {/* This page runs on your own computer, so it can say what the service said. */}
              {answer.problem?.message && <p className="facts">{answer.problem.message}</p>}
              {answer.model && answer.state !== 'writing' && <p className="facts">{answer.model}</p>}
            </div>,
          ])}
        </div>
      </div>
      <div className="write">
        {!following && <button type="button" className="to-end" onClick={follow}>Go to the newest</button>}
        <PromptBox busy={chat.busy} onSend={({ text }) => send(text)} onStop={chat.stop} />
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

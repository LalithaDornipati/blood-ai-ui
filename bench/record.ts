/**
 * Asks the real AI services and keeps every piece as it came, so that the tests can play the
 * answers again without a network. It costs a few cents: node bench/record.ts [name …]
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { ask, decide } from '../demo/ask.ts'
import type { Format, Service } from '../demo/wire.ts'
import { type Answer, readAnswer } from '../src/stream/answer.ts'

const QUESTIONS: Record<string, [Service, Format, string]> = {
  table: ['claude', 'markdown', 'Compare SQLite, PostgreSQL and DuckDB in a table with one column of numbers. Then show how to open a SQLite file in Python and in TypeScript.'],
  lists: ['claude', 'markdown', 'Give me a packing list for a rainy weekend, with open tasks, two of them done, sub-points and sub-sub-points. Then numbered steps to pack the bag, with a short code block or quote inside one step.'],
  everything: ['claude', 'markdown', 'I test a Markdown reader. Write one example of everything GitHub-flavoured Markdown can do, really formatted and not in code blocks: headings, nested emphasis, strikethrough, links with titles, bare links, reference links, images, nested quotes with lists, tables with alignment, inline code and escaped pipes, code with backticks inside, hard line breaks, escapes, HTML entities, and a rule.'],
  quiz: ['claude', 'markdown', 'Explain time zones and daylight saving time to me, warn me about the most common mistake, and quiz me with two questions.'],
  german: ['claude', 'markdown', 'Erkläre auf Deutsch und danach auf Telugu und Japanisch in je einem Absatz, wie ein Regenbogen entsteht. Nutze fette Wörter und ein paar Emojis.'],
  maths: ['claude', 'markdown', 'Show me step by step why the square root of 2 is irrational, and how much 5 * 3 * 2 and 2 ** 10 are in Python. Mention the file names __init__.py and my_file_name.py.'],
  jsx: ['claude', 'jsx', 'Compare tea and coffee in a table, show a TypeScript function that converts Celsius to Fahrenheit, warn me about one mistake, and quiz me once.'],
  'local-table': ['local', 'markdown', 'Compare three kinds of bread in a table and give me a short recipe with numbered steps.'],
  'local-code': ['local', 'markdown', 'How do I read a JSON file in Python and in TypeScript? Show short code for both and name one common mistake.'],
  'local-lists': ['local', 'markdown', 'Give me a short packing list for a rainy weekend as GitHub task lists with sub-points, two of them done.'],
  'local-quiz': ['local', 'markdown', 'Explain time zones in two sentences, warn me about one mistake with the Note component, and quiz me once with the Quiz component.'],
  'local-jsx-table': ['local', 'jsx', 'Compare tea and coffee in a small table and give two tips as a list.'],
  'local-jsx': ['local', 'jsx', 'Explain in three short paragraphs how bread rises.'],
}

/** Whole streams. The café of the live page is invented. */
const STREAMS: Record<string, [Service, string]> = {
  'claude-table.sse': ['claude', 'Which month was the best for the café? Show me all months with revenue and guests in a table.'],
  'claude-asks.sse': ['claude', 'Raise the price of the flat white to 4.20 euros.'],
  'claude-steps.sse': ['claude', 'How do I make an SSH key on a Mac? Step by step, short.'],
  'claude-patch.sse': ['claude', 'Show me a patch that fixes this line of src/sum.js: for (let i = 0; i <= list.length; i++)'],
  'ollama.ndjson': ['local', 'Give me three short steps to brew tea.'],
}

const chosen = process.argv.slice(2)
const wanted = (name: string) => chosen.length === 0 || chosen.includes(name)
const names = Object.keys(QUESTIONS).filter(wanted), streams = Object.keys(STREAMS).filter(wanted)
for (const folder of ['test/answers', 'test/streams']) mkdirSync(folder, { recursive: true })

async function record(name: string) {
  const [service, format, question] = QUESTIONS[name]!
  const started = Date.now()
  const pieces: string[] = []
  let first = 0, before = '', last: Answer | undefined
  const signal = AbortSignal.timeout(100_000)
  for await (const answer of readAnswer(ask({ service, format, turns: [{ role: 'user', text: question }] }, signal), { signal })) {
    last = answer
    const text = answer.parts.flatMap(p => (p.type === 'text' ? [p.text] : [])).join('\n\n')
    if (text.length > before.length) { first ||= Date.now() - started; pieces.push(text.slice(before.length)) }
    before = text
  }
  const { model = '', problem } = last!, end = problem ? `problem: ${problem.message}` : last!.end ?? last!.state
  console.log(`${name}: ${model} ${end}, ${before.length} letters in ${pieces.length} pieces, longest ${Math.max(0, ...pieces.map(p => p.length))}, first after ${first} ms, all after ${Date.now() - started} ms`)
  if (!problem) writeFileSync(`test/answers/${name}.json`, `${JSON.stringify({ question, format, model, end, pieces }, null, 1)}\n`)
}

/** Keeps the whole stream as the service sent it, with everything that is not text. Every tool gets a yes. */
async function recordStream(name: string) {
  const [service, question] = STREAMS[name]!
  const answer = await ask({ service, format: 'markdown', turns: [{ role: 'user', text: question }] }, AbortSignal.timeout(100_000))
  let all = ''
  const letters = new TextDecoder()
  for await (const piece of answer.body!) {
    const more = letters.decode(piece, { stream: true })
    all += more
    const id = /"tool-approval-request".*?"approvalId":"([^"]+)"/.exec(more)?.[1]
    if (id) decide({ id, allowed: true })
  }
  console.log(`${name}: ${answer.status}, ${all.length} letters`)
  // Signatures are long, and only Claude itself can use them. The ids belong to one account.
  const ids = new Map<string, string>()
  const clean = all.replace(/"signature":"[^"]{20,}"/g, '"signature":"…"').replace(/"approvalId":"[^"]+"/g, '"approvalId":"approval_1"')
    .replace(/\b(msg|toolu)_[A-Za-z0-9]{12,}/g, (id, kind: string) => {
      if (!ids.has(id)) ids.set(id, `${kind}_${[...ids.values()].filter(v => v.startsWith(kind)).length + 1}`)
      return ids.get(id)!
    })
  if (answer.ok) writeFileSync(`test/streams/${name}`, clean)
}

// The local model answers one question at a time.
const local = names.filter(name => QUESTIONS[name]![0] === 'local')
await Promise.all([
  ...names.filter(name => !local.includes(name)).map(record), ...streams.map(recordStream),
  (async () => { for (const name of local) await record(name) })(),
])

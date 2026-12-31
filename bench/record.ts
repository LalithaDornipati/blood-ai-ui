/**
 * Asks the real AI services and keeps every piece as it came, so that the tests can play the
 * answers again without a network. It costs a few cents: node bench/record.ts [name …]
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { ask } from '../demo/ask.ts'
import type { Format, Service } from '../demo/wire.ts'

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

const chosen = process.argv.slice(2)
const names = Object.keys(QUESTIONS).filter(name => chosen.length === 0 || chosen.includes(name))
mkdirSync('test/answers', { recursive: true })

async function record(name: string) {
  const [service, format, question] = QUESTIONS[name]!
  const started = Date.now()
  const pieces: string[] = []
  let first = 0, model = '', end = ''
  for await (const moment of ask({ service, format, turns: [{ role: 'user', text: question }] }, AbortSignal.timeout(100_000))) {
    if ('text' in moment) { first ||= Date.now() - started; pieces.push(moment.text) }
    if ('end' in moment) ({ model, end } = moment)
    if ('problem' in moment) end = `problem: ${moment.message}`
  }
  const letters = pieces.join('').length
  console.log(`${name}: ${model} ${end}, ${letters} letters in ${pieces.length} pieces, longest ${Math.max(0, ...pieces.map(p => p.length))}, first after ${first} ms, all after ${Date.now() - started} ms`)
  if (model) writeFileSync(`test/answers/${name}.json`, `${JSON.stringify({ question, format, model, end, pieces }, null, 1)}\n`)
}

// The local model answers one question at a time.
const local = names.filter(name => QUESTIONS[name]![0] === 'local')
await Promise.all([
  ...names.filter(name => !local.includes(name)).map(record),
  (async () => { for (const name of local) await record(name) })(),
])

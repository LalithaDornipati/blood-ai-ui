/**
 * How long does the browser code need to draw an answer while it arrives in small pieces?
 * This is the whole way from the text to React's elements in a page, not only the reading.
 *   blood-ai-ui     this library
 *   react-markdown  with remark-gfm for tables. The most common way
 *   Streamdown      made by Vercel for answers that arrive in pieces
 * Code colours are off everywhere. Run `npm run build` first: this measures the built files.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { cpus } from 'node:os'
import { JSDOM } from 'jsdom'
import { createElement, type ReactNode } from 'react'

const { window } = new JSDOM('<!doctype html>', { pretendToBeVisual: true })
for (const name of ['window', 'document', 'HTMLElement', 'Element', 'Node', 'MutationObserver', 'SVGElement', 'getComputedStyle'] as const) {
  Object.defineProperty(globalThis, name, { value: name === 'window' ? window : window[name], configurable: true })
}
if (process.env.NODE_ENV !== 'production') throw new Error('React is slow in development. Use npm run bench:render.')
const { createRoot } = await import('react-dom/client')
const { flushSync } = await import('react-dom')
const { default: ReactMarkdown } = await import('react-markdown')
const { default: remarkGfm } = await import('remark-gfm')
const { Streamdown } = await import('streamdown')
/** In a variable, so that the type check works before the first build. */
const built: string = '../dist/index.js'
const { loadEngine, StreamingAnswer } = await import(built) as typeof import('../src/index.ts')
const { PART } = await import('./text.ts')

const renderCode = ({ code }: { code: string }) => createElement('pre', null, createElement('code', null, code))
const code = { pre: 'pre', code: 'code' } as const
const plugins = [remarkGfm]
const ways: Record<string, (text: string) => ReactNode> = {
  'blood-ai-ui': text => createElement(StreamingAnswer, { text, streaming: true, renderCode }),
  'react-markdown': text => createElement(ReactMarkdown, { remarkPlugins: plugins, children: text }),
  Streamdown: text => createElement(Streamdown, { components: code, children: text }),
}
const names = Object.keys(ways)

/** The time for a whole answer, in milliseconds. */
function run(way: string, pieces: string[], check = true): number {
  const box = document.createElement('div')
  document.body.append(box)
  const root = createRoot(box)
  let text = ''
  const start = performance.now()
  for (const piece of pieces) { text += piece; flushSync(() => root.render(ways[way]!(text))) }
  const time = performance.now() - start
  if (check && (!box.querySelector('table') || !box.querySelector('pre'))) throw new Error(`${way} did not draw the answer`)
  root.unmount()
  box.remove()
  return time
}

await loadEngine()
console.log(`${cpus()[0]!.model}, Node ${process.version}, jsdom. Pieces of 16 letters.\n`)
console.log(`| Answer | Pieces | ${names.join(' | ')} | Rounds |\n|--:|--:|${'--:|'.repeat(names.length + 1)}`)
const sizes = process.argv.slice(2).map(Number)
for (const kilobytes of sizes.length > 0 ? sizes : [2, 6, 12]) {
  const pieces = PART.repeat(Math.ceil((kilobytes * 1000) / PART.length)).slice(0, kilobytes * 1000).match(/[^]{1,16}/g)!
  for (const name of names) run(name, pieces.slice(0, 125))
  const times = new Map(names.map(n => [n, [] as number[]]))
  const stop = performance.now() + 8000
  let rounds = 0
  for (; rounds < 3 || performance.now() < stop; rounds++) {
    for (let k = 0; k < names.length; k++) { const name = names[(rounds + k) % names.length]!; times.get(name)!.push(run(name, pieces)) }
  }
  const middle = names.map(n => times.get(n)!.sort((a, b) => a - b)[rounds >> 1]!)
  console.log(`| ${kilobytes} KB | ${pieces.length} | ${middle.map(t => `${Number(t.toPrecision(2)).toLocaleString('en')} ms`).join(' | ')} | ${rounds} |`)
}

// Real answers in the pieces in which they came from the AI. Everything is drawn again after each piece.
console.log(`\n| Real answer | Letters | Pieces | ${names.join(' | ')} |\n|:--|--:|--:|${'--:|'.repeat(names.length)}`)
for (const file of readdirSync('test/answers').sort()) {
  const { format, pieces } = JSON.parse(readFileSync(`test/answers/${file}`, 'utf8')) as { format: string; pieces: string[] }
  if (format !== 'markdown') continue
  const middle = names.map(name => { run(name, pieces, false); return [0, 0, 0].map(() => run(name, pieces, false)).sort((a, b) => a - b)[1]! })
  console.log(`| ${file.replace('.json', '')} | ${pieces.join('').length} | ${pieces.length} | ${middle.map(t => `${Number(t.toPrecision(2)).toLocaleString('en')} ms`).join(' | ')} |`)
}
process.exit(0)

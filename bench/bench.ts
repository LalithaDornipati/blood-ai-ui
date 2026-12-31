/**
 * How long does it take to read an answer while it arrives in small pieces?
 *   blood       this library: the Blood engine, with everything needed to call it from JavaScript
 *   typescript  the same parser in TypeScript, which also reads only what is new
 *   again       `marked` reads the whole text again for every piece, as many chat pages do
 * All three run in turns, so that a busy moment on the computer hits them equally.
 */
import { cpus } from 'node:os'
import { marked } from 'marked'
import { loadEngine, MarkdownStream } from '../src/engine/engine.ts'
import { TypeScriptStream } from './parser.ts'
import { PART } from './text.ts'

const ways = {
  blood(pieces: string[]) {
    const s = new MarkdownStream()
    for (const p of pieces) s.push(p)
    return s.push('', true).length
  },
  typescript(pieces: string[]) {
    const s = new TypeScriptStream()
    for (const p of pieces) s.push(p)
    return s.push('', true).length
  },
  again(pieces: string[]) {
    let text = '', n = 0
    for (const p of pieces) { text += p; n = marked.lexer(text).length }
    return n
  },
}
type Way = keyof typeof ways
const names = Object.keys(ways) as Way[]

const cut = (text: string) => text.match(/[^]{1,4}/g)!
const median = (n: number[]) => n.toSorted((a, b) => a - b)[n.length >> 1]!

await loadEngine()
console.log(`${cpus()[0]!.model}, Node ${process.version}. Pieces of 4 letters. Median of all runs.\n`)
console.log('| Answer | Pieces | Blood | TypeScript | marked, whole text each time | Runs |\n|--:|--:|--:|--:|--:|--:|')
let used = 0
for (const kilobytes of [2, 8, 20]) {
  const pieces = cut(PART.repeat(Math.ceil((kilobytes * 1000) / PART.length)).slice(0, kilobytes * 1000))
  for (const name of names) for (let i = 0; i < 3; i++) used += ways[name](pieces)
  const times: Record<Way, number[]> = { blood: [], typescript: [], again: [] }
  const stop = performance.now() + 8_000
  for (let round = 0; round < 9 || performance.now() < stop; round++) {
    for (let k = 0; k < names.length; k++) {
      const name = names[(round + k) % names.length]!
      const start = performance.now()
      used += ways[name](pieces)
      times[name].push(performance.now() - start)
    }
  }
  const ms = (name: Way) => `${Number(median(times[name]).toPrecision(2)).toLocaleString('en')} ms`
  console.log(`| ${kilobytes} KB | ${pieces.length} | ${ms('blood')} | ${ms('typescript')} | ${ms('again')} | ${times.blood.length} |`)
}
if (used === 0) throw new Error('Nothing was read')

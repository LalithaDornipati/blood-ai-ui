import { beforeAll, expect, it } from 'vitest'
import { TypeScriptStream } from '../bench/parser.ts'
import { loadEngine, MarkdownStream } from '../src/engine/engine.ts'

beforeAll(() => loadEngine())

const PARTS = [
  '\n', '\n', '\n\n', ' ', ' ', '  ', '\t', '\r\n', 'word', 'ü', '€', '👍🏽', 'a_b', '*', '**', '***', '_', '__', '~~', '`', '``', '```', '```ts\n',
  '~~~', '[', ']', '](', '(', ')', '![', '[1]', '[^2]', 'https://a.b/c', 'http://x', '<https://a.b>', '<br>', '<', '>', '> ', '# ', '## ', '#', '- ', '- [ ] ',
  '- [x] ', '1. ', '2) ', '10. ', '| ', '|', ' | ', '|--|', '|:-|-:|', '---', '***\n', '\\', '\\|', '!', '.', '    ', '"t"', '<b>', '&', '&amp;', '&#', '9', ';',
]

/** The same numbers on every run, so that a failure can be repeated. */
function random(seed: number) {
  return (below: number) => {
    seed = (seed + 0x6d2b79f5) | 0
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x
    return ((x ^ (x >>> 14)) >>> 0) % below
  }
}

it('agrees with a second parser after every piece of 3,000 random texts', () => {
  for (let seed = 0; seed < 3000; seed++) {
    const pick = random(seed)
    const pieces = Array.from({ length: 5 + pick(40) }, () => PARTS[pick(PARTS.length)]!)
    const blood = new MarkdownStream(), twin = new TypeScriptStream()
    let text = ''
    for (const [i, piece] of pieces.entries()) {
      text += piece
      const done = i === pieces.length - 1
      // Only the engine looks for other views.
      const blocks = blood.push(piece, done).map(({ settled, node }) => ({ settled, node }))
      expect(blocks, `text ${seed}: ${JSON.stringify(text)}`).toEqual(twin.push(piece, done))
    }
  }
}, 60_000)

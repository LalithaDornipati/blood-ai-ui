import { beforeAll, describe, expect, it } from 'vitest'
import { compareLines, highlight, loadEngine, MarkdownStream } from '../src/engine/engine.ts'

beforeAll(loadEngine)

const whole = (text: string) => new MarkdownStream().push(text, true).map(b => b.node)

describe('MarkdownStream', () => {
  it('formats a text', () => {
    expect(whole('Hello **you**')).toEqual([
      { type: 'paragraph', children: [{ type: 'text', text: 'Hello ' }, { type: 'strong', children: [{ type: 'text', text: 'you' }] }] },
    ])
  })

  it('keeps an emoji whole when it is cut in two', () => {
    const s = new MarkdownStream()
    const [a, b] = ['😀'.slice(0, 1), '😀'.slice(1)]
    s.push(`Hi ${a}`)
    expect(s.push(`${b} **there**`, true).map(x => x.node)).toEqual(whole('Hi 😀 **there**'))
  })

  it('gives the same settled block objects each time', () => {
    const s = new MarkdownStream()
    s.push('One\n\n')
    const first = s.push('Two\n\nThree\n\n')[0]
    expect(first).toMatchObject({ settled: true })
    expect(s.push('Four')[0]).toBe(first)
  })

  it('gives the same result one letter at a time', () => {
    const text = '# Ü\n\n1. a **b**\n   - c `d`\n\n| x | y |\n|---|--:|\n| 1 | 2 |\n\n```ts\nconst é = 1\n```\n\nEnd [1] 😀.'
    const s = new MarkdownStream()
    for (const letter of text) s.push(letter)
    expect(s.push('', true).map(b => b.node)).toEqual(whole(text))
  })

  it('takes a lone half of an emoji without losing its place', () => {
    expect(whole('\ud83d **b**')).toHaveLength(1)
    expect(() => whole('\ud83d')).not.toThrow()
  })

  it('handles nothing at all', () => { expect(whole('')).toEqual([]) })
})

describe('highlight', () => {
  it('finds colours by position', () => {
    const code = 'const ä = "x" // y'
    const found = highlight(code, 'ts').map(t => [t.colour, code.slice(t.start, t.end)])
    expect(found).toContainEqual(['keyword', 'const'])
    expect(found).toContainEqual(['string', '"x"'])
    expect(found).toContainEqual(['comment', '// y'])
  })
  it.each(['python', 'rust', 'json', 'bash', 'sql', 'html', 'css', 'nonsense', ''])('accepts %s', language => {
    expect(() => highlight('a { b: 1 } "c" # d\n', language)).not.toThrow()
  })
})

describe('compareLines', () => {
  it('marks the part of a line that changed', () => {
    expect(compareLines('a\nlet n = 1;\n', 'a\nlet n = 25;\nz\n')).toEqual([
      { kind: 'same', oldNumber: 1, newNumber: 1, text: 'a', start: 0, marks: [] },
      { kind: 'removed', oldNumber: 2, newNumber: undefined, text: 'let n = 1;', start: 2, marks: [{ from: 8, to: 9 }] },
      { kind: 'added', oldNumber: undefined, newNumber: 2, text: 'let n = 25;', start: 2, marks: [{ from: 8, to: 10 }] },
      { kind: 'added', oldNumber: undefined, newNumber: 3, text: 'z', start: 14, marks: [] },
    ])
  })
  it('marks single words when a line changed in several places', () => {
    const [old, fresh] = compareLines("go(a.join('n'), { type: 'csv' })", "go(BOM + a.join('rn'), { type: 'csv;utf' })")
    const marked = (c: typeof old) => c!.marks.map(m => c!.text.slice(m.from, m.to))
    expect(marked(old)).toEqual(['n'])
    expect(marked(fresh)).toEqual(['BOM + ', 'rn', ';utf'])
  })

  it('gives back both texts, whatever they are', () => {
    const texts = ['', '\n', 'a', 'a\n', 'ü €\n👍🏽 b\n\nc', 'x\r\ny\r\n', 'the same\nthing', 'a b c d e f g h', 'h g f e d c b a', '\ud800 lone']
    for (const a of texts) for (const b of texts) {
      const lines = compareLines(a, b)
      const side = (skip: string) => lines.filter(l => l.kind !== skip).map(l => l.text)
      expect(side('added').join('\n').trimEnd()).toBe(a.toWellFormed().replaceAll('\r', '').trimEnd())
      expect(side('removed').join('\n').trimEnd()).toBe(b.toWellFormed().replaceAll('\r', '').trimEnd())
      for (const l of lines) for (const m of l.marks) expect(m.from >= 0 && m.from < m.to && m.to <= l.text.length).toBe(true)
    }
  })
})

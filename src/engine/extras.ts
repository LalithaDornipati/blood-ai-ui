/**
 * Finds formulas and calculations in Markdown before the text reaches the engine. Each one is replaced
 * by a short tag that the engine passes on like a component of the page.
 */
import { readExpression } from './expression.ts'
import type { Node } from './ops.ts'

/** A formula, or what a calculation came to. */
export type Piece = { type: 'math'; tex: string; block: boolean } | { type: 'result'; nodes: Node[] }

/** The name of the tag. Its only prop is the number of the piece. */
export const PIECE = 'AiPiece'

const LONGEST_FORMULA = 5000
const LONGEST_INLINE = 500
/** Where a decision is needed: a line, code, a tag, a formula, a calculation or an escaped sign. */
const NEXT = /[\n`<${\\]/g
/** A line that opens a block of code. Lists and quotes may stand in front of it. */
const FENCE = /^(?:[ \t>]|[-*+][ \t]|\d{1,9}[.)][ \t])*(`{3,}|~{3,})/
/** The start of a line that may still become one. */
const HALF_FENCE = /^(?:[ \t>]|[-*+](?:[ \t]|$)|\d{1,9}(?:$|[.)](?:[ \t]|$)))*(?:`{0,2}|~{0,2})$/
const BLANK_LINE = /\n[ \t>]*\n/

export class Extras {
  readonly pieces: Piece[] = []
  readonly #math: boolean
  readonly #names: ReadonlySet<string> | undefined
  readonly #tag: RegExp | undefined
  #text = ''
  #at = 0
  /** Where the line starts that `#at` stands in. */
  #line = 0
  #lineStart = true
  /** The signs that end the block of code we are in, and the line that opened it. */
  #fence = ''
  #opened = -1
  /** How many backticks end the code inside a line that we are in. */
  #code = 0
  /** The sign that has to arrive before it is worth looking again. */
  #until = ''

  /** `expressions` are the names of the components that a calculation may use, or nothing to leave braces alone. */
  constructor(components: readonly string[], math: boolean, expressions: boolean) {
    this.#math = math
    this.#names = expressions ? new Set(components) : undefined
    this.#tag = components.length > 0 ? new RegExp(`^<(?:${components.join('|')})(?![\\w.])`) : undefined
  }

  /** Takes the next part of the text and returns what the engine may read by now. */
  push(more: string, done: boolean): string {
    this.#text += more
    // A tag can hold a long list of data. Reading it again for each new piece would take time.
    if (this.#until && !done && !more.includes(this.#until)) return ''
    this.#until = ''
    const text = this.#text
    let out = ''
    const keep = (to: number) => { out += text.slice(this.#at, to); this.#at = to }
    const put = (piece: Piece, to: number) => {
      out += `<${PIECE} n={${this.pieces.length}} />`
      this.pieces.push(piece)
      this.#at = to
    }

    while (this.#at < text.length) {
      const at = this.#at
      if (this.#lineStart) {
        const rest = text.slice(at, at + 200), end = rest.indexOf('\n')
        const line = end < 0 ? rest : rest.slice(0, end)
        if (!done && end < 0 && rest.length < 200 && !this.#fence && (HALF_FENCE.test(line) || FENCE.test(line))) break
        this.#line = at
        this.#lineStart = false
        if (!this.#fence) {
          const opens = FENCE.exec(line)
          // More backticks on the same line make it code inside a line.
          if (opens && (opens[1]![0] === '~' || !line.includes('`', opens[0].length))) {
            this.#fence = opens[1]!
            this.#opened = at
            this.#code = 0
            continue
          }
          if (/^[ \t>]*$/.test(line) && (end >= 0 || done)) this.#code = 0
        }
      }
      if (this.#fence) {
        const end = text.indexOf('\n', at)
        keep(end < 0 ? text.length : end + 1)
        if (end < 0) break
        const line = text.slice(this.#line, end).replace(/^[ \t>]+/, '').trimEnd()
        if (this.#line !== this.#opened && line.length >= this.#fence.length && line === this.#fence[0]!.repeat(line.length)) this.#fence = ''
        this.#lineStart = true
        continue
      }

      NEXT.lastIndex = at
      const next = NEXT.exec(text)
      if (!next) { keep(text.length); break }
      const i = next.index
      keep(i)
      switch (next[0]) {
        case '\n': keep(i + 1); this.#lineStart = true; continue
        case '`': {
          let end = i
          while (text[end] === '`') end++
          if (end === text.length && !done) return out
          if (!this.#code) this.#code = end - i
          else if (this.#code === end - i) this.#code = 0
          keep(end)
          continue
        }
      }
      if (this.#code) { keep(i + 1); continue }
      const found = this.#find(next[0], i, done)
      if (found === 'more' && !done) return out
      if (typeof found === 'object') put(found.piece, found.end)
      else keep(typeof found === 'number' ? found : i + 1)
    }
    return out
  }

  /** What stands at `at`: a piece and its end, the end of something to pass on as it is, or neither. */
  #find(sign: string, at: number, done: boolean): { piece: Piece; end: number } | number | 'more' | 'no' {
    const text = this.#text
    if (sign === '\\') {
      const next = text[at + 1]
      if (next === undefined) return 'more'
      if (this.#math && (next === '[' || next === '(')) {
        const formula = this.#between(at, next === '[' ? '\\]' : '\\)', next === '[' ? LONGEST_FORMULA : LONGEST_INLINE, done)
        if (formula !== 'no') return formula
      }
      return next === '\n' ? at + 1 : at + 2
    }
    if (sign === '<') {
      if (/^<(?:[A-Za-z][\w.]*)?$/.test(text.slice(at, at + 80))) return 'more'
      if (!this.#tag?.test(text.slice(at, at + 80))) return 'no'
      const end = endOfTag(text, at)
      if (end === 'more') this.#until = '>'
      return end
    }
    if (sign === '{') {
      if (!this.#names) return 'no'
      const comment = /^\{\s*(\/\*)?/.exec(text.slice(at, at + LONGEST_FORMULA))!
      if (comment[1]) {
        const end = /^\{\s*\/\*[^]*?\*\/\s*\}/.exec(text.slice(at, at + LONGEST_FORMULA))
        if (end) return { piece: { type: 'result', nodes: [] }, end: at + end[0].length }
        return text.length - at < LONGEST_FORMULA ? 'more' : 'no'
      }
      const read = readExpression(text, at, this.#names)
      return typeof read === 'string' ? read : { piece: { type: 'result', nodes: read.nodes }, end: read.end }
    }
    if (!this.#math) return 'no'
    let end = at
    while (text[end] === '$') end++
    if (end === text.length && end - at < 3) return 'more'
    // A `$` in an address or behind a word is no formula: `US$5`, `https://a.b/?q=$x$`.
    const before = /\S*$/.exec(text.slice(Math.max(this.#line, at - 300), at))![0]
    if (end - at > 2 || /[\w$]$/.test(before) || before.includes('://')) return end
    return end - at === 2 ? this.#between(at, '$$', LONGEST_FORMULA, done) : this.#inline(at, done)
  }

  /** A formula between two pairs of signs, over several lines but not over an empty one. */
  #between(at: number, close: string, longest: number, done: boolean): { piece: Piece; end: number } | 'more' | 'no' {
    const part = this.#text.slice(at + 2, at + 2 + longest)
    let end = part.indexOf(close)
    while (close === '$$' && end > 0 && part[end - 1] === '\\') end = part.indexOf(close, end + 1)
    const inside = end < 0 ? part : part.slice(0, end)
    if (BLANK_LINE.test(inside)) return 'no'
    if (end < 0) return part.length < longest && !done ? 'more' : 'no'
    // In a quote, each line of the formula starts with `>`.
    const quoted = /^[ \t]*>/.test(this.#text.slice(this.#line, at))
    const tex = (quoted ? inside.replace(/\n[ \t]*(?:>[ \t]?)+/g, '\n') : inside).trim()
    return tex === '' ? 'no' : { piece: { type: 'math', tex, block: close !== '\\)' }, end: at + 4 + end }
  }

  /**
   * A formula between single `$`. Money has the same sign, so there are rules: no space just inside, no
   * digit behind it, and no whole words or code in it, as in "$5 and $6".
   */
  #inline(at: number, done: boolean): { piece: Piece; end: number } | 'more' | 'no' {
    const text = this.#text, stop = Math.min(text.length, at + LONGEST_INLINE)
    if (/\s/.test(text[at + 1]!)) return 'no'
    const word = /\d/.test(text[at + 1]!) ? /^ (?!d[a-z]\b)[A-Za-z]{2,}(?![\w\\])/ : /^ [A-Za-z]{3,}(?![\w\\])/
    let braces = 0
    for (let i = at + 1; i < stop; i++) {
      const c = text[i]
      if (c === '\\') { i++; continue }
      // Code inside a line binds more strongly.
      if (c === '`') return 'no'
      if (c === '{') braces++
      if (c === '}') braces--
      if (c === '\n') {
        const next = /^\n[ \t>]*(\n?)/.exec(text.slice(i))!
        if (next[1]) return 'no'
        if (i + next[0].length >= text.length) return done ? 'no' : 'more'
      }
      if (c === ' ' && braces <= 0) {
        const rest = text.slice(i, i + 40)
        if (word.test(rest) && (done || !/^ [A-Za-z]+$/.test(rest))) return 'no'
      }
      if (c === '$') {
        if (/\s/.test(text[i - 1]!)) continue
        const next = text[i + 1]
        if (next === undefined && !done) return 'more'
        if (next !== undefined && /[\d$]/.test(next)) continue
        return { piece: { type: 'math', tex: text.slice(at + 1, i), block: false }, end: i + 1 }
      }
    }
    return stop < at + LONGEST_INLINE && !done ? 'more' : 'no'
  }
}

/** The end of the tag that starts at `at`. Texts and braces in it may hold any sign. */
function endOfTag(text: string, at: number): number | 'more' {
  let braces = 0
  for (let i = at + 1; i < text.length; i++) {
    const c = text[i]!
    if (c === '"' || c === "'" || (c === '`' && braces > 0)) {
      // Only inside braces does a backslash keep a text open.
      for (i++; i < text.length && text[i] !== c; i++) if (text[i] === '\\' && braces > 0) i++
    } else if (c === '{') braces++
    else if (c === '}') braces--
    else if (c === '>' && braces <= 0) return i + 1
  }
  return 'more'
}

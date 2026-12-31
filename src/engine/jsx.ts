/** Reads values that an AI wrote in JSX. Nothing here is ever run: only plain data gets through. */
export type Data = string | number | boolean | null | undefined | Data[] | { [name: string]: Data }

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', ndash: '–', mdash: '—', hellip: '…', copy: '©', reg: '®', trade: '™',
  euro: '€', pound: '£', deg: '°', times: '×', divide: '÷', plusmn: '±', micro: 'µ', middot: '·', bull: '•', larr: '←', rarr: '→',
  uarr: '↑', darr: '↓', le: '≤', ge: '≥', ne: '≠', infin: '∞', laquo: '«', raquo: '»', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', bdquo: '„',
  check: '✓', cross: '✗', star: '☆', starf: '★', hearts: '♥', harr: '↔', rArr: '⇒', hArr: '⇔', frac12: '½', frac14: '¼', frac34: '¾', sup2: '²', sup3: '³',
  asymp: '≈', equiv: '≡', sum: '∑', radic: '√', pi: 'π', alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', Delta: 'Δ', lambda: 'λ', mu: 'μ', sigma: 'σ', omega: 'ω', Omega: 'Ω',
  sect: '§', para: '¶', permil: '‰', cent: '¢', yen: '¥', iexcl: '¡', iquest: '¿', shy: '\u00ad', ensp: '\u2002', emsp: '\u2003', thinsp: '\u2009', zwj: '\u200d', zwnj: '\u200c',
  vert: '|', ast: '*', lowbar: '_', num: '#', grave: '`', lbrace: '{', rbrace: '}', lbrack: '[', rbrack: ']', lpar: '(', rpar: ')', bsol: '\\',
  auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß', eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç', ntilde: 'ñ',
}

/** `&amp;` becomes `&`. A name that is not known stays as it is. */
export const readEntities = (text: string): string =>
  text.replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|(\w{2,10}));/gi, (whole, hex?: string, decimal?: string, name?: string) => {
    if (name) return Object.hasOwn(ENTITIES, name) ? ENTITIES[name]! : whole
    const code = hex ? parseInt(hex, 16) : Number(decimal)
    return code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : whole
  })

const ESCAPES: Record<string, string> = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v', 0: '\0', '\n': '' }

/**
 * Reads the escapes in a text between quotes. JavaScript would read `\d` as `d`. Here it stays,
 * because an AI that writes it in code forgot to escape it.
 */
export const readEscapes = (text: string): string =>
  text.includes('\\')
    ? text.replace(/\\(?:u\{([\da-f]{1,6})\}|u([\da-f]{4})|x([\da-f]{2})|([^]))/gi, (whole, a?: string, b?: string, c?: string, one?: string) => {
      if (one === undefined) {
        const code = parseInt((a ?? b ?? c)!, 16)
        return code <= 0x10ffff ? String.fromCodePoint(code) : whole
      }
      return ESCAPES[one] ?? (/[\\'"`$]/.test(one) ? one : whole)
    })
    : text

const TOKEN = /\s*(?:([[\]{}:,])|("(?:[^"\\]|\\[^])*"|'(?:[^'\\]|\\[^])*'|`(?:[^`\\]|\\[^])*`)|(-?\.?\d(?:[\w$.]|(?<=e)[+-])*)|([A-Za-z_$][\w$]*))/iy
const WORDS: Record<string, Data> = { true: true, false: false, null: null, undefined }
const DEEPEST = 32

/** Reads a value such as `[{ name: 'a', size: 3 }]`. Throws for everything that is not plain data. */
export function readData(source: string): Data {
  let at = 0
  type Token = { mark?: string; text?: string; number?: number; word?: string }
  const next = (): Token => {
    TOKEN.lastIndex = at
    const found = TOKEN.exec(source)
    if (!found) throw new Error('This is not plain data')
    at = TOKEN.lastIndex
    const [, mark, text, number, word] = found
    if (mark) return { mark }
    if (number) {
      const read = Number(number.replaceAll('_', ''))
      if (Number.isNaN(read)) throw new Error('This is not plain data')
      return { number: read }
    }
    if (word) return { word }
    if (text![0] === '`' && !/^(?:[^\\$]|\\[^]|\$(?!\{))*$/.test(text!)) throw new Error('This is not plain data')
    return { text: readEscapes(text!.slice(1, -1)) }
  }
  const value = (token: Token, depth: number): Data => {
    if (depth > DEEPEST) throw new Error('This is too deep')
    if (token.text !== undefined) return token.text
    if (token.number !== undefined) return token.number
    if (token.word !== undefined && Object.hasOwn(WORDS, token.word)) return WORDS[token.word]
    if (token.mark === '[') {
      const list: Data[] = []
      for (let t = next(); t.mark !== ']'; t = next()) {
        list.push(value(t, depth + 1))
        t = next()
        if (t.mark === ']') break
        if (t.mark !== ',') throw new Error('A comma is missing')
      }
      return list
    }
    if (token.mark === '{') {
      const pairs: [string, Data][] = []
      for (let t = next(); t.mark !== '}'; t = next()) {
        const name = t.text ?? t.word ?? t.number
        if (name === undefined || next().mark !== ':') throw new Error('This is not plain data')
        pairs.push([String(name), value(next(), depth + 1)])
        t = next()
        if (t.mark === '}') break
        if (t.mark !== ',') throw new Error('A comma is missing')
      }
      return Object.fromEntries(pairs)
    }
    throw new Error('This is not plain data')
  }
  const result = value(next(), 0)
  if (source.slice(at).trim() !== '') throw new Error('This is not plain data')
  return result
}

/** Names with a special meaning in React. An AI must not set them. */
export const FORBIDDEN = /^(?:dangerouslySetInnerHTML|innerHTML|srcDoc|ref|key|children|is|__proto__|on[A-Z].*)$/

/** Adds one prop, or leaves it out if it is not plain data. `form`: 0 no value, 1 a text, 2 in braces. */
export function addProp(props: Record<string, Data>, name: string, form: number, source: string): void {
  if (FORBIDDEN.test(name)) return
  try { props[name] = form === 0 ? true : form === 1 ? readEntities(source) : readData(source) } catch { /* It stays out. */ }
}

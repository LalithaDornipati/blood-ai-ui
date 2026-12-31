/**
 * Works out `{…}` in an answer, such as `{(1200).toLocaleString('en')}` or `{rows.map(…)}` over a list
 * that stands there. The text comes from an AI, so it is never run as code: this file knows sums,
 * comparisons, a few methods and the page's own components. Everything else stays text.
 */
import { type Data, FORBIDDEN, readEntities, readEscapes } from './jsx.ts'
import type { Node } from './ops.ts'

/** More text may still turn this into a calculation. */
class Unfinished extends Error {}
/** This is no calculation, or one that is not allowed. */
class Refused extends Error {}
const refuse = (): never => { throw new Refused() }

/** Elements in a value, such as `<Badge>new</Badge>`. */
class Shown { nodes: Node[]; constructor(nodes: Node[]) { this.nodes = nodes } }
type Arrow = (...values: Value[]) => Value
type Value = Data | Shown | Arrow | Value[] | { [name: string]: Value }
type Scope = Map<string, Value>
type Work = (scope: Scope) => Value
type Bind = (scope: Scope, value: Value) => void

const LONGEST = 5000
const DEEPEST = 60
/** Together they keep a hostile text from taking all time or memory. */
const MOST_STEPS = 20_000
const LONGEST_RESULT = 20_000
let steps = 0
const step = () => { if (++steps > MOST_STEPS) refuse() }

const isNumber = (v: Value): v is number => typeof v === 'number'
const isText = (v: Value): v is string => typeof v === 'string'
const isList = (v: Value): v is Value[] => Array.isArray(v)
const isObject = (v: Value): v is { [name: string]: Value } =>
  typeof v === 'object' && v !== null && !isList(v) && !(v instanceof Shown)
const number = (v: Value): number => (isNumber(v) ? v : refuse())
const small = <T extends string | Value[]>(v: T): T => (v.length > LONGEST_RESULT ? refuse() : v)

const plus = (a: Value, b: Value): Value =>
  isNumber(a) && isNumber(b) ? a + b : (isNumber(a) || isText(a)) && (isNumber(b) || isText(b)) ? small(`${a}${b}`) : refuse()
const compare = (work: (a: number | string, b: number | string) => boolean) => (a: Value, b: Value): Value =>
  (isNumber(a) && isNumber(b)) || (isText(a) && isText(b)) ? work(a, b) : refuse()
const sum = (work: (a: number, b: number) => number) => (a: Value, b: Value): Value => work(number(a), number(b))
const same = (a: Value, b: Value) => a === b
const alike = (a: Value, b: Value) => a === b || (a == null && b == null)

/** How strongly each sign binds, and what it does. The first three look at their right side only if they need it. */
const SIGNS: Record<string, [strength: number, work?: (a: Value, b: Value) => Value]> = {
  '??': [1], '||': [2], '&&': [3],
  '===': [4, same], '==': [4, alike], '!==': [4, (a, b) => !same(a, b)], '!=': [4, (a, b) => !alike(a, b)],
  '<': [5, compare((a, b) => a < b)], '>': [5, compare((a, b) => a > b)],
  '<=': [5, compare((a, b) => a <= b)], '>=': [5, compare((a, b) => a >= b)],
  '+': [6, plus], '-': [6, sum((a, b) => a - b)],
  '*': [7, sum((a, b) => a * b)], '/': [7, sum((a, b) => a / b)], '%': [7, sum((a, b) => a % b)],
  '**': [8, sum((a, b) => a ** b)],
}

const MATHS = ['abs', 'ceil', 'floor', 'round', 'trunc', 'sqrt', 'cbrt', 'pow', 'min', 'max', 'exp', 'log', 'log2', 'log10', 'sin', 'cos', 'tan', 'hypot', 'sign'] as const
const CONSTANTS: Record<string, number> = { PI: Math.PI, E: Math.E, SQRT2: Math.SQRT2 }

const arrow = (v: Value): Arrow => (typeof v === 'function' ? v : refuse())
const width = (v: Value): number => (number(v) <= 200 ? number(v) : refuse())
const optional = (v: Value): number | undefined => (v === undefined ? undefined : number(v))
const text = (v: Value): string => (isText(v) ? v : refuse())
const each = (list: Value[], work: Value): ((v: Value, i: number) => Value) => {
  const of = arrow(work)
  return (v, i) => { step(); return of(v, i, list) }
}

type Methods<T> = Record<string, (self: T, ...given: Value[]) => Value>
const OF_NUMBER: Methods<number> = {
  toFixed: (n, digits) => n.toFixed(optional(digits)),
  toPrecision: (n, digits) => n.toPrecision(optional(digits)),
  toString: (n: number) => String(n),
  toLocaleString: (n: number, language?: Value, options?: Value) =>
    n.toLocaleString(language === undefined ? undefined : text(language), isObject(options) ? options as Intl.NumberFormatOptions : undefined),
}
const OF_TEXT: Methods<string> = {
  toString: (t: string) => t, toUpperCase: t => t.toUpperCase(), toLowerCase: t => t.toLowerCase(), trim: t => t.trim(),
  slice: (t, from, to) => t.slice(optional(from), optional(to)),
  includes: (t, part) => t.includes(text(part)), startsWith: (t, part) => t.startsWith(text(part)), endsWith: (t, part) => t.endsWith(text(part)),
  padStart: (t, size, fill) => t.padStart(width(size), fill === undefined ? ' ' : text(fill)),
  padEnd: (t, size, fill) => t.padEnd(width(size), fill === undefined ? ' ' : text(fill)),
  split: (t, by) => t.split(text(by)),
}
const OF_LIST: Methods<Value[]> = {
  map: (l, work) => l.map(each(l, work)),
  filter: (l, work) => l.filter(each(l, work)),
  find: (l, work) => l.find(each(l, work)),
  some: (l, work) => l.some(each(l, work)),
  every: (l, work) => l.every(each(l, work)),
  reduce: (l, work, first) => {
    const of = arrow(work)
    const next = (sum: Value, v: Value, i: number) => { step(); return of(sum, v, i, l) }
    return first === undefined ? l.reduce(next) : l.reduce(next, first)
  },
  slice: (l, from, to) => l.slice(optional(from), optional(to)),
  at: (l, i) => l.at(number(i)),
  concat: (l, more) => small([...l, ...(isList(more) ? more : [more])]),
  includes: (l, v) => l.includes(v), indexOf: (l, v) => l.indexOf(v),
  join: (l, by) => small(l.map(v => (isNumber(v) || isText(v) ? String(v) : refuse())).join(by === undefined ? ',' : text(by))),
}

function call(self: Value, name: string, given: Value[]): Value {
  step()
  const methods = (isNumber(self) ? OF_NUMBER : isText(self) ? OF_TEXT : isList(self) ? OF_LIST : refuse()) as Methods<Value>
  return Object.hasOwn(methods, name) ? methods[name]!(self, ...given) : refuse()
}

function member(self: Value, name: Value): Value {
  if (isList(self) || isText(self)) {
    if (name === 'length') return self.length
    return isNumber(name) ? self[name] : refuse()
  }
  if (!isObject(self) || !(isText(name) || isNumber(name))) return refuse()
  return Object.hasOwn(self, name) ? self[name] : undefined
}

/** What a value looks like in the answer. */
function show(value: Value): Node[] {
  if (value === undefined || value === null || typeof value === 'boolean') return []
  if (isText(value) || isNumber(value)) return [{ type: 'text', text: String(value) }]
  if (value instanceof Shown) return value.nodes
  return isList(value) ? value.flatMap(show) : refuse()
}

/** Only plain data may become a prop. */
function plain(value: Value): value is Data {
  if (typeof value === 'function' || value instanceof Shown) return false
  return isList(value) ? value.every(plain) : isObject(value) ? Object.values(value).every(plain) : true
}

const TAGS: Record<string, (children: Node[]) => Node> = {
  p: children => ({ type: 'paragraph', children }), blockquote: children => ({ type: 'quote', children }),
  strong: children => ({ type: 'strong', children }), b: children => ({ type: 'strong', children }),
  em: children => ({ type: 'emphasis', children }), i: children => ({ type: 'emphasis', children }),
  del: children => ({ type: 'struck', children }), s: children => ({ type: 'struck', children }),
  ul: children => ({ type: 'bullets', spaced: false, children }), ol: children => ({ type: 'numbers', spaced: false, first: 1, children }),
  li: children => ({ type: 'item', task: 'none', children }),
  code: children => ({ type: 'code', text: children.map(c => (c.type === 'text' ? c.text : '')).join('') }),
  br: () => ({ type: 'break' }), hr: () => ({ type: 'rule' }),
}

const SPACE = /(?:\s|\/\*[^]*?\*\/)*/y
const TOKEN = /(\d[\d_]*(?:\.[\d_]+)?(?:e[+-]?\d+)?|\.\d[\d_]*(?:e[+-]?\d+)?)|([A-Za-z_$][\w$]*)|("(?:[^"\\\n]|\\[^])*"|'(?:[^'\\\n]|\\[^])*')|(=>|\*\*|[!=]==?|[<>]=|&&|\|\||\?\?|\?\.(?!\d)|[-+*/%<>!?:.,()[\]{}`])/iy
type Token = { at: number; end: number; number?: string; word?: string; quoted?: string; sign?: string }

class Reader {
  readonly #text: string
  readonly #names: ReadonlySet<string>
  /** The names that exist at this place, such as the parameters of an arrow function. */
  #known: string[] = []
  #depth = 0
  at: number

  constructor(text: string, at: number, names: ReadonlySet<string>) {
    this.#text = text
    this.at = at
    this.#names = names
  }

  #space(): void {
    SPACE.lastIndex = this.at
    SPACE.exec(this.#text)
    this.at = SPACE.lastIndex
    if (this.at >= this.#text.length || this.#text.startsWith('/*', this.at)) throw new Unfinished()
  }

  #peek(): Token {
    this.#space()
    TOKEN.lastIndex = this.at
    const found = TOKEN.exec(this.#text)
    if (!found) {
      // The first half of a sign, such as `=` or `&`.
      if (this.at + 1 >= this.#text.length) throw new Unfinished()
      // A text between quotes may still be arriving, but it never goes over the end of its line.
      if (/["']/.test(this.#text[this.at]!) && !this.#text.includes('\n', this.at)) throw new Unfinished()
      return refuse()
    }
    const end = TOKEN.lastIndex
    // `=` may become `=>`, and `12` may become `123`.
    if (end >= this.#text.length && /[\w$.=!<>&|?*/]$/.test(found[0]) && !found[3]) throw new Unfinished()
    if (found[1] && /^e[+-]?$/i.test(this.#text.slice(end))) throw new Unfinished()
    return {
      at: this.at, end,
      ...(found[1] && { number: found[1] }), ...(found[2] && { word: found[2] }), ...(found[3] && { quoted: found[3] }), ...(found[4] && { sign: found[4] }),
    }
  }

  #take(): Token { const token = this.#peek(); this.at = token.end; return token }

  #skip(sign: string): boolean {
    const token = this.#peek()
    if (token.sign !== sign) return false
    this.at = token.end
    return true
  }

  expect(sign: string): void { if (!this.#skip(sign)) refuse() }

  value(): Work {
    if (++this.#depth > DEEPEST) refuse()
    const start = this.#binary(0)
    let work = start
    if (this.#skip('?')) {
      const yes = this.value()
      this.expect(':')
      const no = this.value()
      work = scope => (start(scope) ? yes(scope) : no(scope))
    }
    this.#depth--
    return work
  }

  #binary(least: number): Work {
    let left = this.#unary()
    for (;;) {
      const token = this.#peek(), sign = token.sign
      if (!sign || !Object.hasOwn(SIGNS, sign)) return left
      const [strength, work] = SIGNS[sign]!
      if (strength <= least) return left
      this.at = token.end
      const a = left, b = this.#binary(sign === '**' ? strength - 1 : strength)
      left = work ? scope => work(a(scope), b(scope))
        : sign === '&&' ? scope => a(scope) && b(scope)
          : sign === '||' ? scope => a(scope) || b(scope)
            : scope => a(scope) ?? b(scope)
    }
  }

  #unary(): Work {
    const { sign, end } = this.#peek()
    if (sign !== '!' && sign !== '-' && sign !== '+') return this.#chain(this.#single())
    if (++this.#depth > DEEPEST) refuse()
    this.at = end
    const work = this.#unary()
    this.#depth--
    return sign === '!' ? scope => !work(scope) : sign === '-' ? scope => -number(work(scope)) : scope => number(work(scope))
  }

  /** `.name`, `[0]` and `.name(…)` behind a value. */
  #chain(work: Work): Work {
    for (;;) {
      const { sign, end } = this.#peek()
      const self = work, maybe = sign === '?.'
      if (sign !== '[' && sign !== '.' && !maybe) return work
      this.at = end
      if (sign === '[' || (maybe && this.#skip('['))) {
        const name = this.value()
        this.expect(']')
        work = scope => {
          const on = self(scope)
          return maybe && on == null ? undefined : member(on, name(scope))
        }
      } else {
        const name = this.#take().word ?? refuse()
        if (this.#skip('(')) {
          const given = this.#list(')', () => this.#given())
          work = scope => {
            const on = self(scope)
            return maybe && on == null ? undefined : call(on, name, given.map(g => g(scope)))
          }
        } else {
          work = scope => {
            const on = self(scope)
            return maybe && on == null ? undefined : member(on, name)
          }
        }
      }
    }
  }

  #list<T>(end: string, read: () => T): T[] {
    const all: T[] = []
    while (!this.#skip(end)) {
      all.push(read())
      if (this.#skip(end)) break
      this.expect(',')
    }
    return all
  }

  /** What stands between the parentheses of a method: a value or an arrow function. */
  #given(): Work {
    const start = this.at
    this.#space()
    // Parameters hold only names and brackets. Whether an arrow follows is known once they have ended.
    const [parameters] = /^(?:[\w$]+|\([\w$\s,:{}[\]]*\)?)?/.exec(this.#text.slice(this.at))!
    const after = this.at + parameters.length
    if (parameters !== '' && (parameters[0] !== '(' || parameters.endsWith(')') || after >= this.#text.length)) {
      const behind = /^\s*(=>?)?/.exec(this.#text.slice(after))!
      if (behind[1] !== '=>' && after + behind[0].length >= this.#text.length) throw new Unfinished()
      if (behind[1] === '=>') return this.#arrow()
    }
    this.at = start
    return this.value()
  }

  #arrow(): Work {
    const before = this.#known.length
    const binds = this.#skip('(') ? this.#list(')', () => this.#bind()) : [this.#bind()]
    this.expect('=>')
    const body = this.value()
    this.#known.length = before
    return scope => (...values) => {
      const inner = new Map(scope)
      binds.forEach((bind, i) => bind(inner, values[i]))
      return body(inner)
    }
  }

  /** A parameter: `row`, `{ name, size: s }` or `[name, size]`. */
  #bind(): Bind {
    const token = this.#take()
    if (token.word) {
      const name = token.word
      this.#known.push(name)
      return (scope, value) => { scope.set(name, value) }
    }
    if (token.sign === '[') {
      const parts = this.#list(']', () => this.#bind())
      return (scope, value) => parts.forEach((bind, i) => bind(scope, member(value, i)))
    }
    if (token.sign !== '{') return refuse()
    const parts = this.#list('}', (): Bind => {
      const name = this.#peek().word ?? refuse()
      if (/^\s*:/.test(this.#text.slice(this.#peek().end))) {
        this.at = this.#peek().end
        this.expect(':')
      }
      const bind = this.#bind()
      return (scope, value) => bind(scope, member(value, name))
    })
    return (scope, value) => parts.forEach(bind => bind(scope, value))
  }

  #single(): Work {
    const token = this.#take()
    if (token.number) {
      const read = Number(token.number.replaceAll('_', ''))
      return Number.isNaN(read) ? refuse() : () => read
    }
    if (token.quoted) {
      const read = readEscapes(token.quoted.slice(1, -1))
      return () => read
    }
    if (token.word) return this.#word(token.word)
    switch (token.sign) {
      case '(': {
        const work = this.value()
        this.expect(')')
        return work
      }
      case '[': {
        const parts = this.#list(']', () => this.value())
        return scope => parts.map(part => part(scope))
      }
      case '{': {
        const pairs = this.#list('}', (): [string, Work] => {
          const { word, quoted, number } = this.#take()
          const name = word ?? (quoted ? readEscapes(quoted.slice(1, -1)) : number ?? refuse())
          this.expect(':')
          return [name, this.value()]
        })
        return scope => Object.fromEntries(pairs.map(([name, work]) => [name, work(scope)]))
      }
      case '`': return this.#template()
      case '<': return this.#element()
      default: return refuse()
    }
  }

  #word(word: string): Work {
    if (this.#known.includes(word)) return scope => scope.get(word)
    switch (word) {
      case 'true': return () => true
      case 'false': return () => false
      case 'null': return () => null
      case 'undefined': return () => undefined
      case 'Math': {
        this.expect('.')
        const name = this.#take().word ?? refuse()
        if (Object.hasOwn(CONSTANTS, name)) return () => CONSTANTS[name]
        const known = MATHS.find(m => m === name) ?? refuse()
        this.expect('(')
        const given = this.#list(')', () => this.value())
        return scope => (Math[known] as (...n: number[]) => number)(...given.map(g => number(g(scope))))
      }
      case 'Object': {
        this.expect('.')
        const name = this.#take().word
        if (name !== 'entries' && name !== 'keys' && name !== 'values') return refuse()
        this.expect('(')
        const given = this.value()
        this.expect(')')
        return scope => {
          const of = given(scope)
          return isObject(of) ? Object[name](of) as Value[] : refuse()
        }
      }
      default: return refuse()
    }
  }

  /** The rest of a text between backticks, with `${…}` in it. */
  #template(): Work {
    const parts: Work[] = []
    for (;;) {
      const found = /^(?:[^`\\$]|\\[^]|\$(?!\{|$))*/.exec(this.#text.slice(this.at))![0]
      this.at += found.length
      if (this.at + 1 >= this.#text.length) throw new Unfinished()
      const words = readEscapes(found)
      parts.push(() => words)
      if (this.#text[this.at] === '`') { this.at++; break }
      this.at += 2
      parts.push(this.value())
      this.expect('}')
    }
    return scope => small(parts.map(part => {
      const value = part(scope)
      return isNumber(value) || isText(value) || typeof value === 'boolean' ? String(value) : refuse()
    }).join(''))
  }

  /** The end of what is here, or an error if it may go on. */
  #match(pattern: RegExp): string {
    const found = pattern.exec(this.#text.slice(this.at))?.[0] ?? ''
    this.at += found.length
    if (this.at >= this.#text.length) throw new Unfinished()
    return found
  }

  /** An element. Its `<` is read already. */
  #element(): Work {
    if (++this.#depth > DEEPEST) refuse()
    const name = this.#match(/^[A-Za-z][\w.]*/)
    if (name !== '' && !this.#names.has(name) && !Object.hasOwn(TAGS, name)) refuse()
    const props: [string, Work][] = []
    let alone = false
    for (;;) {
      this.#match(/^\s*/)
      if (this.#text[this.at] === '>') { this.at++; break }
      if (this.#text[this.at] === '/') {
        this.at++
        if (this.#match(/^>?/) !== '>') refuse()
        alone = true
        break
      }
      const prop = this.#match(/^[A-Za-z_][\w:-]*/)
      if (prop === '' || name === '') refuse()
      this.#match(/^\s*/)
      if (this.#text[this.at] !== '=') { props.push([prop, () => true]); continue }
      this.at++
      this.#match(/^\s*/)
      const quote = this.#text[this.at]
      if (quote === '{') {
        this.at++
        props.push([prop, this.value()])
        this.expect('}')
      } else if (quote === '"' || quote === "'") {
        const end = this.#text.indexOf(quote, this.at + 1)
        if (end < 0) throw new Unfinished()
        const read = readEntities(this.#text.slice(this.at + 1, end))
        this.at = end + 1
        props.push([prop, () => read])
      } else refuse()
    }
    const children = alone ? [] : this.#children(name)
    this.#depth--
    return scope => {
      step()
      const inside = children.flatMap(child => show(child(scope)))
      if (name === '') return new Shown(inside)
      if (!this.#names.has(name)) return new Shown([TAGS[name]!(inside)])
      const given: Record<string, Data> = {}
      for (const [prop, work] of props) {
        if (FORBIDDEN.test(prop)) continue
        const value = work(scope)
        if (plain(value)) given[prop] = value
      }
      return new Shown([{ type: 'component', name, props: given, children: inside }])
    }
  }

  #children(name: string): Work[] {
    const all: Work[] = []
    for (;;) {
      const words = this.#match(/^[^<{]*/)
      // As in JSX: line breaks and the spaces around them are only there for the one who writes.
      const read = readEntities(words.replace(/^[^\S\n]*\n\s*|\s*\n[^\S\n]*$/g, '').replace(/\s*\n\s*/g, ' '))
      if (read !== '') all.push(() => read)
      if (this.#text.startsWith('</', this.at)) {
        this.at += 2
        if (this.#match(/^[A-Za-z][\w.]*/) !== name) refuse()
        this.#match(/^\s*/)
        if (this.#text[this.at++] !== '>') refuse()
        return all
      }
      if (this.at + 1 >= this.#text.length) throw new Unfinished()
      if (this.#text[this.at++] === '<') { all.push(this.#element()); continue }
      if (this.#skip('}')) continue
      all.push(this.value())
      this.expect('}')
    }
  }
}

/**
 * Reads the calculation that starts with the `{` at `at`. `more` means that its end may still arrive,
 * `no` that this is text. `names` are the components that may stand in it.
 */
export function readExpression(text: string, at: number, names: ReadonlySet<string>): { end: number; nodes: Node[] } | 'more' | 'no' {
  const reader = new Reader(text.slice(at, at + LONGEST), 1, names)
  try {
    const work = reader.value()
    reader.expect('}')
    steps = 0
    return { end: at + reader.at, nodes: show(work(new Map())) }
  } catch (error) {
    // Everything else is a sum that JavaScript refuses too, such as `(1).toFixed(999)`.
    return error instanceof Unfinished && text.length - at < LONGEST ? 'more' : 'no'
  }
}

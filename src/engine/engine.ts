import { type Block, toBlocks } from './ops.ts'
import { WASM } from './wasm.ts'

interface Exports {
  memory: WebAssembly.Memory
  __wasm_call_ctors?(): void
  blood_alloc(size: number, align: number): number
  blood_free(at: number, size: number): void
  doc_open(format: number, names: number, size: number): bigint
  doc_close(doc: bigint): void
  doc_push(doc: bigint, at: number, size: number, done: number): number
  doc_read(doc: bigint, at: number, words: number): void
  code_tokens(code: number, size: number, language: number, languageSize: number, out: number, words: number): number
  code_changes(before: number, size: number, after: number, afterSize: number, out: number, words: number): number
}

export type Colour =
  | 'keyword' | 'string' | 'comment' | 'number' | 'type' | 'function' | 'property' | 'constant' | 'added' | 'removed' | 'info'
export interface Token { colour: Colour; start: number; end: number }

export interface Change {
  kind: 'same' | 'removed' | 'added'
  oldNumber: number | undefined
  newNumber: number | undefined
  text: string
  /** Where the line starts in the old text, or in the new one for an added line. */
  start: number
  /** The parts that changed in a line that was replaced, counted from the start of the line. */
  marks: { from: number; to: number }[]
}

const COLOURS: Colour[] = [
  'keyword', 'string', 'comment', 'number', 'type', 'function', 'property', 'constant', 'added', 'removed', 'info',
]
const KINDS = ['same', 'removed', 'added'] as const
const encoder = new TextEncoder()

let module: Promise<WebAssembly.Module> | undefined
let ready: Engine | undefined
let failed = false
const waiting = new Set<() => void>()

/** One running copy of the Blood engine. After a crash it is thrown away and a new one is made. */
class Engine {
  readonly #compiled: WebAssembly.Module
  readonly #e: Exports
  // Two places in Blood's memory that stay, because asking for memory for every word takes time.
  #input = { at: 0, size: 0, view: new Uint8Array() }
  #output = { at: 0, size: 0 }

  constructor(compiled: WebAssembly.Module) {
    this.#compiled = compiled
    this.#e = new WebAssembly.Instance(compiled, {}).exports as unknown as Exports
    this.#e.__wasm_call_ctors?.()
  }

  /** Calls into Blood. A crash there must not break the page or the calls that come after it. */
  call<T>(work: (e: Exports) => T): T {
    try {
      return work(this.#e)
    } catch (error) {
      if (ready === this) ready = new Engine(this.#compiled)
      throw error
    }
  }

  /** Writes a short text into Blood's memory and returns its size in bytes. */
  write(text: string): { at: number; size: number } {
    const wanted = text.length * 3
    if (wanted > this.#input.size) this.#input = { ...this.#grow(this.#input, wanted), view: new Uint8Array() }
    const { at, size } = this.#input
    // The view is empty after the memory grew.
    if (this.#input.view.length === 0) this.#input.view = new Uint8Array(this.#e.memory.buffer, at, size)
    return { at, size: encoder.encodeInto(text, this.#input.view).written }
  }

  /** Lets Blood write `words` numbers. They are only valid until the next call. */
  read(words: number, work: (at: number) => void): Uint32Array {
    if (words * 4 > this.#output.size) this.#output = this.#grow(this.#output, words * 4)
    work(this.#output.at)
    return new Uint32Array(this.#e.memory.buffer, this.#output.at, words)
  }

  #grow(old: { at: number; size: number }, wanted: number): { at: number; size: number } {
    if (old.size > 0) this.#e.blood_free(old.at, old.size)
    const size = Math.max(4096, wanted * 2), at = this.#e.blood_alloc(size, 16) >>> 0
    if (at === 0) throw new Error('The text engine is out of memory')
    return { at, size }
  }
}

/** Copies data into the engine's memory for the length of one call. */
function lend<T>(e: Exports, data: Uint8Array, work: (at: number) => T): T {
  if (data.length === 0) return work(0)
  const at = e.blood_alloc(data.length, 16) >>> 0
  if (at === 0) throw new Error('The text engine is out of memory')
  new Uint8Array(e.memory.buffer, at, data.length).set(data)
  const result = work(at)
  e.blood_free(at, data.length)
  return result
}

/** Lets Blood write `words` numbers and returns a copy of them. */
function borrow(e: Exports, words: number, work: (at: number) => number): { needed: number; numbers: Uint32Array } {
  const at = words === 0 ? 0 : e.blood_alloc(words * 4, 16) >>> 0
  if (words > 0 && at === 0) throw new Error('The text engine is out of memory')
  const needed = work(at) >>> 0
  const numbers = new Uint32Array(e.memory.buffer, at, Math.min(needed, words)).slice()
  if (words > 0) e.blood_free(at, words * 4)
  return { needed, numbers }
}

/** The same, for a result whose size is only known afterwards. */
function borrowEnough(e: Exports, guess: number, work: (at: number, words: number) => number): Uint32Array {
  const first = borrow(e, guess, at => work(at, guess))
  return first.needed <= guess ? first.numbers : borrow(e, first.needed, at => work(at, first.needed)).numbers
}

/**
 * Starts the engine. Components do this by themselves. Call it early to have the first answer
 * formatted from its first word.
 */
export async function loadEngine(): Promise<void> {
  if (ready) return
  try {
    module ??= WebAssembly.compile(Uint8Array.from(atob(WASM), c => c.charCodeAt(0)))
    const compiled = await module
    ready ??= new Engine(compiled)
  } catch (error) {
    failed = true
    module = undefined
    throw error
  } finally {
    for (const tell of waiting) tell()
  }
}

/** `loading` until the engine runs. With `failed`, answers and code show as plain text. */
export const engineState = (): 'loading' | 'ready' | 'failed' => (ready ? 'ready' : failed ? 'failed' : 'loading')

export function onEngineChange(tell: () => void): () => void {
  waiting.add(tell)
  return () => waiting.delete(tell)
}

function running(): Engine {
  if (!ready) throw new Error('Call loadEngine() and wait for it first')
  return ready
}

/** Frees a document that nobody closed. */
const forgotten = new FinalizationRegistry<{ engine: Engine; doc: bigint }>(({ engine, doc }) => {
  if (engine === ready) engine.call(e => e.doc_close(doc))
})

/** A text that arrives in pieces. */
abstract class TextStream {
  #engine = running()
  #doc: bigint
  #text = ''
  /** Half of an emoji, kept until its other half arrives. */
  #half = ''
  #settled: Block[] = []
  #closed = false

  constructor(format: number, components: readonly string[]) {
    const names = encoder.encode(components.join(' '))
    this.#doc = this.#engine.call(e => lend(e, names, at => e.doc_open(format, at, names.length)))
    if (this.#doc === 0n) throw new Error('The text engine is out of memory')
    forgotten.register(this, { engine: this.#engine, doc: this.#doc }, this)
  }

  get text(): string { return this.#text + this.#half }

  /** Adds text and returns every block so far. Settled blocks are the same objects each time. */
  push(more: string, done = false): Block[] {
    if (this.#closed) throw new Error('This text is already finished')
    let piece = this.#half + more
    this.#half = ''
    const last = piece.charCodeAt(piece.length - 1)
    if (!done && last >= 0xd800 && last <= 0xdbff) {
      this.#half = piece.slice(-1)
      piece = piece.slice(0, -1)
    }
    // A half without its other half can't be sent. The replacement has the same length.
    piece = piece.toWellFormed()
    this.#text += piece
    const fresh = this.#engine.call(e => {
      const { at, size } = this.#engine.write(piece)
      const count = e.doc_push(this.#doc, at, size, done ? 1 : 0) >>> 0
      return toBlocks(this.#engine.read(count * 4, to => e.doc_read(this.#doc, to, count * 4)), this.#text)
    })
    const all = [...this.#settled, ...fresh]
    this.#settled.push(...fresh.filter(b => b.settled))
    if (done) this.close()
    return all
  }

  close(): void {
    if (this.#closed) return
    this.#closed = true
    forgotten.unregister(this)
    if (this.#engine === ready) this.#engine.call(e => e.doc_close(this.#doc))
  }
}

/** A Markdown text that arrives in pieces. `components` are the names that may stand in it as `<Name />`. */
export class MarkdownStream extends TextStream {
  constructor(components: readonly string[] = []) { super(0, components) }
}

/** The same for a text in JSX, such as `<p>Hello <strong>you</strong></p>`. It is read, never run. */
export class JsxStream extends TextStream {
  constructor() { super(1, []) }
}

/** Finds the coloured parts of a piece of code. Unknown languages give a result too, only simpler. */
export function highlight(code: string, language: string): Token[] {
  const data = encoder.encode(code.toWellFormed()), name = encoder.encode(language)
  const numbers = running().call(e =>
    lend(e, data, a => lend(e, name, b =>
      borrowEnough(e, data.length + 32, (at, words) => e.code_tokens(a, data.length, b, name.length, at, words)))))
  const tokens: Token[] = []
  for (let i = 0; i < numbers.length; i += 3) {
    tokens.push({ colour: COLOURS[numbers[i]! - 1]!, start: numbers[i + 1]!, end: numbers[i + 2]! })
  }
  return tokens
}

type Range = { from: number; to: number }
type Line = Omit<Change, 'marks'>

function compare(before: string, after: string): Line[] {
  const a = encoder.encode(before), b = encoder.encode(after)
  const lines = before.split('\n').length + after.split('\n').length
  const n = running().call(e =>
    lend(e, a, from => lend(e, b, to =>
      borrowEnough(e, lines * 5, (at, words) => e.code_changes(from, a.length, to, b.length, at, words)))))
  const out: Line[] = []
  for (let i = 0; i < n.length; i += 5) {
    const kind = KINDS[n[i]!]!, start = n[i + 3]!
    out.push({
      kind,
      oldNumber: n[i + 1] || undefined,
      newNumber: n[i + 2] || undefined,
      text: (kind === 'added' ? after : before).slice(start, n[i + 4]),
      start,
    })
  }
  return out
}

/** One word per line, so that the engine can compare the words of two lines. */
const inWords = (line: string) => line.replace(/[\p{L}\p{N}\p{M}_]+|\s+|[^\p{L}\p{N}\p{M}_\s]/gu, '$&\n')

/** The parts that differ between a line and the line that replaced it. Empty when marks would not help. */
function differingWords(old: string, fresh: string): [Range[], Range[]] {
  const marks = { removed: [] as Range[], added: [] as Range[] }
  const at = { removed: 0, added: 0 }
  let shared = 0
  const step = (side: 'removed' | 'added', length: number, differs: boolean) => {
    const last = marks[side].at(-1), from = at[side]
    at[side] += length
    if (!differs) return
    if (last?.to === from) last.to = at[side]
    else marks[side].push({ from, to: at[side] })
  }
  for (const { kind, text } of compare(inWords(old), inWords(fresh))) {
    if (kind !== 'added') step('removed', text.length, kind === 'removed')
    if (kind !== 'removed') step('added', text.length, kind === 'added')
    if (kind === 'same') shared += text.trim().length
  }
  const enough = shared * 3 >= Math.min(old.trim().length, fresh.trim().length)
  return enough && marks.removed.length + marks.added.length <= 8 ? [marks.removed, marks.added] : [[], []]
}

/** Compares two texts line by line, and word by word where a line was replaced. */
export function compareLines(before: string, after: string): Change[] {
  const changes = compare(before.toWellFormed(), after.toWellFormed()).map((line): Change => ({ ...line, marks: [] }))
  for (let i = 0; i < changes.length; i++) {
    let middle = i
    while (changes[middle]?.kind === 'removed') middle++
    for (let k = 0; i + k < middle && changes[middle + k]?.kind === 'added'; k++) {
      const old = changes[i + k]!, fresh = changes[middle + k]!
      ;[old.marks, fresh.marks] = differingWords(old.text, fresh.text)
    }
    if (middle > i) i = middle - 1
  }
  return changes
}

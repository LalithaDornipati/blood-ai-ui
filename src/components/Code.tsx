import { type ReactNode, memo, useMemo, useState } from 'react'
import { type Change, type Token, compareLines, highlight } from '../engine/engine.ts'
import { classes, CopyButton, Hidden, useEngine } from './shared.tsx'

const NAMES: Record<string, string> = {
  js: 'JavaScript', jsx: 'JavaScript', javascript: 'JavaScript', ts: 'TypeScript', tsx: 'TypeScript', typescript: 'TypeScript',
  py: 'Python', python: 'Python', rs: 'Rust', rust: 'Rust', sh: 'Shell', bash: 'Shell', zsh: 'Shell', shell: 'Shell',
  json: 'JSON', sql: 'SQL', html: 'HTML', css: 'CSS', yaml: 'YAML', yml: 'YAML', toml: 'TOML', c: 'C', cpp: 'C++',
  go: 'Go', java: 'Java', kotlin: 'Kotlin', swift: 'Swift', blood: 'Blood', diff: 'Changes', md: 'Markdown', text: 'Text', txt: 'Text',
}

/** A piece of a line in one colour. */
interface Piece { text: string; colour: string; marked: boolean }

/** Cuts `code[start..start + length]` where a colour or a mark begins or ends. */
function pieces(code: string, start: number, length: number, tokens: Token[], marks: Change['marks'] = []): Piece[] {
  const end = start + length
  const cuts = new Set([start, end])
  for (const m of marks) { cuts.add(start + m.from); cuts.add(start + m.to) }
  const here = tokens.filter(t => t.end > start && t.start < end)
  for (const t of here) { cuts.add(Math.max(t.start, start)); cuts.add(Math.min(t.end, end)) }
  const at = [...cuts].sort((a, b) => a - b)
  const out: Piece[] = []
  for (let i = 0; i + 1 < at.length; i++) {
    const from = at[i]!, to = at[i + 1]!
    out.push({
      text: code.slice(from, to),
      colour: here.find(t => t.start <= from && t.end >= to)?.colour ?? '',
      marked: marks.some(m => from >= start + m.from && to <= start + m.to),
    })
  }
  return out
}

const same = (a: Piece[], b: Piece[]) =>
  a.length === b.length && a.every((p, i) => p.text === b[i]!.text && p.colour === b[i]!.colour && p.marked === b[i]!.marked)

/** One line. While code is arriving, only the lines that changed are drawn again. */
const Line = memo(
  ({ line }: { line: Piece[] }) => line.map((p, i) => {
    const text = p.colour ? <span key={i} className={`ai-c-${p.colour}`}>{p.text}</span> : p.text
    return p.marked ? <mark key={i}>{text}</mark> : text
  }),
  (a, b) => same(a.line, b.line),
)

/** The tokens of each line, so that a long file is not searched again for every line. */
function byLine(code: string, tokens: Token[]): { start: number; text: string; tokens: Token[] }[] {
  let start = 0, first = 0
  return code.split('\n').map(text => {
    const end = start + text.length
    while (first < tokens.length && tokens[first]!.end <= start) first++
    let last = first
    while (last < tokens.length && tokens[last]!.start < end) last++
    const line = { start, text, tokens: tokens.slice(first, last) }
    start = end + 1
    return line
  })
}

function colours(ready: boolean, code: string, language: string): Token[] {
  if (!ready) return []
  try { return highlight(code, language) } catch { return [] }
}

function Frame({ name, side, children, className }: { name: string; side: ReactNode; children: ReactNode; className?: string }) {
  return (
    <figure className={classes('ai-code', className)}>
      <figcaption><span className="ai-code-name">{name}</span>{side}</figcaption>
      {children}
    </figure>
  )
}

export interface CodeBlockProps {
  code: string
  /** Short name such as `ts` or `python`. */
  language?: string
  /** A file name. Shown instead of the language. */
  name?: string
  className?: string
}

/** Code with colours and a copy button. */
export function CodeBlock({ code, language = '', name, className }: CodeBlockProps) {
  const ready = useEngine()
  const shown = code.endsWith('\n') ? code.slice(0, -1) : code
  const short = language.split(/\s/)[0]!.toLowerCase()
  const lines = useMemo(
    () => byLine(shown, colours(ready, shown, short)).map(l => pieces(shown, l.start, l.text.length, l.tokens)),
    [ready, shown, short],
  )
  const title = name ?? NAMES[short] ?? (short || 'Code')
  return (
    <Frame name={title} side={<CopyButton text={shown} />} {...(className && { className })}>
      <pre tabIndex={0} role="region" aria-label={`${title}, scrolls sideways`}>
        <code>{lines.map((line, i) => <span key={i} className="ai-line"><Line line={line} />{'\n'}</span>)}</code>
      </pre>
    </Frame>
  )
}

export interface CodeChangesProps {
  before: string
  after: string
  /** A file name. */
  name: string
  language?: string
  /** Unchanged lines to show around each change. */
  context?: number
  /** The number of the first line, for a part of a file. `null` shows no numbers. */
  firstLine?: number | null
  className?: string
}

const SAID = { same: '', removed: 'Removed: ', added: 'Added: ' }
const SIGN = { same: ' ', removed: '−', added: '+' }

/** The changes to one file, line by line. */
export function CodeChanges({ before, after, name, language, context = 3, firstLine = 1, className }: CodeChangesProps) {
  const ready = useEngine()
  const [opened, setOpened] = useState<ReadonlySet<number>>(new Set())
  const short = (language ?? name.split('.').pop() ?? '').toLowerCase()
  const rows = useMemo(() => {
    if (!ready) return undefined
    try {
      const old = byLine(before, colours(ready, before, short)), fresh = byLine(after, colours(ready, after, short))
      return compareLines(before, after).map(change => {
        const added = change.kind === 'added'
        const tokens = added ? fresh[change.newNumber! - 1]?.tokens : old[change.oldNumber! - 1]?.tokens
        return { change, line: pieces(added ? after : before, change.start, change.text.length, tokens ?? [], change.marks) }
      })
    } catch { return undefined }
  }, [ready, before, after, short])

  // Without the engine there is nothing to compare with, so show what the file will be.
  if (!rows) return <CodeBlock code={after} language={short} name={name} {...(className && { className })} />

  const near = rows.map((_, i) => rows.slice(Math.max(0, i - context), i + context + 1).some(r => r.change.kind !== 'same'))
  const count = (kind: Change['kind']) => rows.filter(r => r.change.kind === kind).length
  const added = count('added'), removed = count('removed')

  const out: ReactNode[] = []
  for (let i = 0; i < rows.length; i++) {
    if (!near[i] && !opened.has(i)) {
      const from = i
      while (i + 1 < rows.length && !near[i + 1] && !opened.has(i + 1)) i++
      const hidden = i - from + 1
      // A button that hides three lines saves nothing.
      if (hidden > 3) {
        out.push(
          <button key={from} type="button" className="ai-more"
            onClick={event => {
              // This button is about to go. Keep the keyboard here.
              event.currentTarget.closest('pre')?.focus()
              setOpened(new Set([...opened, ...Array.from({ length: hidden }, (_, k) => from + k)]))
            }}>
            Show {hidden} unchanged lines
          </button>,
        )
        continue
      }
      i = from
    }
    const { change, line } = rows[i]!
    out.push(
      <span key={i} className={`ai-line ai-${change.kind}`}>
        <span className="ai-number" aria-hidden="true">{change.newNumber && firstLine !== null ? change.newNumber + firstLine - 1 : ''}</span>
        <span className="ai-sign" aria-hidden="true">{SIGN[change.kind]}</span>
        <Hidden>{SAID[change.kind]}</Hidden>
        <span className="ai-text"><Line line={line} />{'\n'}</span>
      </span>,
    )
  }
  return (
    <Frame
      name={name} className={classes('ai-changes', className)}
      side={added + removed === 0 ? <span>No changes</span> : (
        <span className="ai-counts">
          <span className="ai-plus" aria-hidden="true">+{added}</span> <span className="ai-minus" aria-hidden="true">−{removed}</span>
          <Hidden>{added} added, {removed} removed</Hidden>
        </span>
      )}
    >
      <pre tabIndex={0} role="region" aria-label={`Changes to ${name}, scrolls sideways`}><code>{out}</code></pre>
    </Frame>
  )
}

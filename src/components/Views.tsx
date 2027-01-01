import { type KeyboardEvent, type PointerEvent, type ReactNode, useId, useState } from 'react'
import { type Node, type View, wordsOf } from '../engine/ops.ts'
import { CodeChanges } from './Code.tsx'
import { classes, Hidden, Icon } from './shared.tsx'

/** Numbers with a name for each. `texts` are the numbers as they were written, with their unit. */
export interface Readings { title: string; labels: string[]; values: number[]; texts: string[]; comma?: boolean }

/** Bars from one common line at zero. Every bar says its own value. */
export function BarChart({ title, labels, values, texts }: Readings) {
  const id = useId()
  const low = Math.min(0, ...values), high = Math.max(0, ...values), range = high - low || 1
  const room = (below: boolean) => Math.max(0, ...texts.filter((_, i) => values[i]! < 0 === below).map(t => t.length))
  const percent = (n: number) => `${Math.round(n * 1e4) / 1e2}%`
  return (
    <figure className="ai-chart" aria-labelledby={id}>
      <figcaption id={id}>{title}</figcaption>
      <ul className="ai-bars" style={{ '--before': `${room(true) && room(true) + 1}ch`, '--after': `${room(false) + 1}ch` } as object}>
        {values.map((value, i) => (
          <li key={i}>
            <span className="ai-bar-name">{labels[i]}<Hidden>: </Hidden></span>
            <span className="ai-bar-room">
              <span
                className={value < 0 ? 'ai-below' : ''}
                style={{ insetInlineStart: percent((Math.min(value, 0) - low) / range), inlineSize: percent(Math.abs(value) / range) }}
              ><span>{texts[i]}</span></span>
            </span>
          </li>
        ))}
      </ul>
    </figure>
  )
}

/** Round numbers from below the lowest to above the highest value. */
export function scale(values: number[]): number[] {
  let low = Math.min(...values), high = Math.max(...values)
  // Starting above zero makes a change look bigger. That is only right when it would not be seen otherwise.
  if (low >= 0 && high - low > high * 0.3) low = 0
  if (high <= 0 && high - low > -low * 0.3) high = 0
  if (low === high) { low = Math.min(0, low); high = Math.max(0, high) || 1 }
  const rough = (high - low) / 3, power = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 2.5, 5, 10].find(n => n * power >= rough * 0.999)! * power
  const first = Math.floor(low / step + 1e-9), last = Math.ceil(high / step - 1e-9)
  return Array.from({ length: last - first + 1 }, (_, i) => Number(((first + i) * step).toPrecision(12)))
}

/** The places with a label below the line: the ends, and between them as many as surely fit. */
function marked(at: number[], longest: number): number[] {
  const need = (longest + 2) / 34, last = at.length - 1
  const chosen = [0]
  for (let i = 1; i < last; i++) if (at[i]! - at[chosen.at(-1)!]! >= need && 1 - at[i]! >= need) chosen.push(i)
  return [...chosen, last]
}

/** A line through moments in time. `moments` puts each value at its true distance from the others. */
export function LineChart({ title, labels, values, texts, comma = false, moments }: Readings & { moments?: number[] }) {
  const id = useId()
  const when = moments ?? values.map((_, i) => i)
  const order = values.map((_, i) => i).sort((a, b) => when[a]! - when[b]!)
  const [chosen, setChosen] = useState<number>()
  const n = order.length, start = when[order[0]!]!, length = when[order[n - 1]!]! - start || 1
  const at = order.map(i => (when[i]! - start) / length)
  const ticks = scale(values), low = ticks[0]!, high = ticks.at(-1)!
  const up = (value: number) => (value - low) / (high - low)
  const said = new Intl.NumberFormat(comma ? 'de' : 'en', { notation: 'compact', maximumFractionDigits: 3 })
  const point = chosen ?? n - 1, row = order[point]!
  const percent = (x: number) => `${x * 100}%`

  function key(event: KeyboardEvent) {
    const steps: Record<string, number> = { ArrowRight: point + 1, ArrowUp: point + 1, ArrowLeft: point - 1, ArrowDown: point - 1, Home: 0, End: n - 1 }
    const to = steps[event.key]
    if (to === undefined) return
    event.preventDefault()
    setChosen(Math.max(0, Math.min(n - 1, to)))
  }
  function move(event: PointerEvent<HTMLElement>) {
    const box = event.currentTarget.getBoundingClientRect(), x = (event.clientX - box.left) / box.width
    setChosen(at.reduce((best, there, i) => (Math.abs(there - x) < Math.abs(at[best]! - x) ? i : best), 0))
  }
  return (
    <figure className="ai-chart ai-line-chart" aria-labelledby={id}>
      <figcaption>
        <span id={id}>{title}</span>
        <span className="ai-reading" aria-hidden="true">{labels[row]} <strong>{texts[row]}</strong></span>
      </figcaption>
      <div className="ai-plot">
        <div className="ai-ticks" aria-hidden="true">
          {/* Not placed, only there to make the column as wide as its longest number. */}
          {ticks.map(t => <span key={t} style={{ insetBlockEnd: percent(up(t)) }}><span>{said.format(t)}</span></span>)}
        </div>
        <div
          className="ai-lines" role="slider" tabIndex={0} aria-label={`${title}, a line chart`} aria-valuemin={1} aria-valuemax={n}
          aria-valuenow={point + 1} aria-valuetext={`${labels[row]}: ${texts[row]}`}
          onKeyDown={key} onPointerMove={move} onPointerDown={move} onPointerLeave={e => { if (e.pointerType === 'mouse') setChosen(undefined) }}
        >
          {ticks.map(t => <i key={t} className={t === 0 ? 'ai-zero' : ''} style={{ insetBlockEnd: percent(up(t)) }} />)}
          <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
            <polyline points={order.map((i, k) => `${at[k]!.toFixed(4)},${(1 - up(values[i]!)).toFixed(4)}`).join(' ')} fill="none" vectorEffect="non-scaling-stroke" />
          </svg>
          {chosen !== undefined && <i className="ai-cross" style={{ left: percent(at[point]!) }} />}
          {order.map((i, k) => (n <= 24 || k === point) && (
            <b key={k} className={k === point ? 'ai-chosen' : ''} style={{ left: percent(at[k]!), bottom: percent(up(values[i]!)) }} />
          ))}
        </div>
        <div className="ai-moments" aria-hidden="true">
          {marked(at, Math.max(...labels.map(l => l.length))).map((k, i, all) => (
            <span key={k} className={i === 0 ? 'ai-first' : i === all.length - 1 ? 'ai-last' : ''} style={{ left: percent(at[k]!) }}>{labels[order[k]!]}</span>
          ))}
        </div>
      </div>
    </figure>
  )
}

/** A table that can also be a chart. The table comes first, because it is what the AI wrote. */
export function TableView({ node, view, children }: { node: Node & { type: 'table' }; view: View & { type: 'chart' }; children: ReactNode }) {
  const [drawn, setDrawn] = useState(false)
  const rows = node.children.map(row => (row.type === 'row' ? row.children.map(cell => wordsOf([cell])) : []))
  const head = rows[0]!, body = rows.slice(1, view.rows + 1), left = rows.slice(view.rows + 1).map(row => row[view.labels])
  const labels = body.map(row => row[view.labels]!)
  return (
    <div className="ai-view">
      {drawn ? (
        <div className="ai-charts">
          {view.series.map(({ column, comma, values }) => {
            const all = { title: head[column]!, labels, values, texts: body.map(row => row[column]!), comma }
            return view.moments ? <LineChart key={column} {...all} moments={view.moments} /> : <BarChart key={column} {...all} />
          })}
        </div>
      ) : children}
      <p className="ai-view-foot">
        <button type="button" className="ai-quiet" onClick={() => setDrawn(!drawn)}>
          <Icon name={drawn ? 'table' : 'chart'} />{drawn ? 'Show as table' : 'Show as chart'}
        </button>
        {drawn && left.length > 0 && <span className="ai-note">“{left.join('”, “')}” is only in the table.</span>}
      </p>
    </div>
  )
}

/** A list with boxes to tick. The ticks are the reader's own and stay on this page. */
export function Checklist({ items, first, done }: {
  items: { words: string; content: ReactNode }[]
  /** The number of the first step. Without it the list has no numbers. */
  first: number | undefined
  done: boolean[]
}) {
  const [ticked, setTicked] = useState(done)
  const count = ticked.filter(Boolean).length
  const List = first === undefined ? 'ul' : 'ol'
  return (
    <div className="ai-view">
      <List className="ai-checklist" {...(first !== undefined && { start: first })}>
        {items.map((item, i) => (
          <li key={i} className={classes(ticked[i] && 'ai-ticked')}>
            <input
              type="checkbox" checked={ticked[i]} aria-label={`${first === undefined ? '' : `${first + i}. `}${item.words}`}
              onChange={() => setTicked(ticked.map((t, k) => (k === i ? !t : t)))}
            />
            {first !== undefined && <span className="ai-step" aria-hidden="true">{first + i}.</span>}
            <div>{item.content}</div>
          </li>
        ))}
      </List>
      <p className="ai-view-foot ai-note" role="status">{count} of {items.length} done</p>
    </div>
  )
}

/** One part of a changed file. */
export interface Patch { name: string; before: string; after: string; firstLine: number | null }

/** Reads a patch such as `git diff` writes it. Signs that an AI forgot count as unchanged lines. */
export function readPatch(patch: string): Patch[] {
  const parts: Patch[] = []
  let name = '', part: Patch | undefined
  const lines = patch.replace(/\r?\n$/, '').split(/\r?\n/)
  for (const [i, line] of lines.entries()) {
    const file = /^(?:\+\+\+|---) (?:[ab]\/)?([^\t]+)/.exec(line)
    // `--- a` only names a file when `+++ b` follows. Otherwise it is a removed line that starts with `--`.
    if (file && (line[0] === '-' ? lines[i + 1]?.startsWith('+++ ') : lines[i - 1]?.startsWith('--- '))) {
      if (file[1] !== '/dev/null') name = file[1]!.trim()
      part = undefined
      continue
    }
    if (/^(?:diff --git |index [\da-f]+\.\.|new file mode |deleted file mode |old mode |new mode |similarity index |rename )/.test(line)) { part = undefined; continue }
    const hunk = /^@@(?: -\d+(?:,\d+)? \+(\d+)(?:,\d+)?)?/.exec(line)
    if (hunk || !part) {
      part = { name, before: '', after: '', firstLine: hunk?.[1] ? Number(hunk[1]) || 1 : null }
      parts.push(part)
      if (hunk) continue
    }
    if (line.startsWith('\\ No newline')) continue
    const text = `${/^[-+ ]/.test(line) ? line.slice(1) : line}\n`
    if (line[0] !== '+') part.before += text
    if (line[0] !== '-') part.after += text
  }
  return parts.filter(p => p.before !== p.after)
}

/** A patch as before and after. */
export function PatchView({ code, children }: { code: string; children: ReactNode }) {
  const [original, setOriginal] = useState(false)
  const parts = readPatch(code)
  if (parts.length === 0) return children
  return (
    <div className="ai-view">
      {original ? children : parts.map((part, i) => (
        <CodeChanges
          key={i} name={part.name || 'Changes'} language={part.name.split('.').pop() ?? ''} before={part.before} after={part.after}
          firstLine={part.firstLine} context={Infinity}
        />
      ))}
      <p className="ai-view-foot">
        <button type="button" className="ai-quiet" onClick={() => setOriginal(!original)}>
          <Icon name={original ? 'edit' : 'file'} />{original ? 'Show as changes' : 'Show original text'}
        </button>
      </p>
    </div>
  )
}

import {
  Component, Fragment, type ComponentType, type ReactNode, createElement, memo, useEffect, useLayoutEffect, useRef, useState,
} from 'react'
import { JsxStream, MarkdownStream } from '../engine/engine.ts'
import { Extras, PIECE, type Piece } from '../engine/extras.ts'
import { type Block, type Node, wordsOf } from '../engine/ops.ts'
import { CodeBlock } from './Code.tsx'
import { classes, Hidden, useEngine } from './shared.tsx'
import { Cite, safeUrl, type Source } from './Sources.tsx'
import { Checklist, PatchView, TableView } from './Views.tsx'

/** Remembers what was read, so that new text costs only its own length. */
class Reader {
  #stream: MarkdownStream | JsxStream | undefined
  #extras: Extras | undefined
  #kind = ''
  #text = ''
  #done = false
  #blocks: Block[] = []

  /** Returns the same blocks for the same text, however often React asks. */
  read(text: string, done: boolean, format: Format, components: string[], math: boolean, expressions: boolean): Block[] | undefined {
    const kind = `${format} ${math} ${expressions} ${components.join(' ')}`
    if (kind !== this.#kind) { this.close(); this.#kind = kind }
    if (this.#stream && text === this.#text && done === this.#done) return this.#blocks
    try {
      if (!this.#stream || this.#done || !text.startsWith(this.#text)) {
        this.close()
        this.#extras = format === 'markdown' && (math || expressions) ? new Extras(components, math, expressions) : undefined
        this.#stream = format === 'jsx' ? new JsxStream() : new MarkdownStream(this.#extras ? [...components, PIECE] : components)
      }
      const more = text.slice(this.#text.length)
      this.#blocks = this.#stream!.push(this.#extras ? this.#extras.push(more, done) : more, done)
      this.#text = text
      this.#done = done
      return this.#blocks
    } catch {
      this.close()
      return undefined
    }
  }

  /** The formulas and calculations that the blocks point to. The list only grows. */
  get pieces(): Piece[] { return this.#extras?.pieces ?? NO_PIECES }

  close(): void {
    this.#stream?.close()
    this.#stream = undefined
    this.#extras = undefined
    this.#text = ''
    this.#done = false
    this.#blocks = []
  }
}

const NO_PIECES: Piece[] = []

type Format = 'markdown' | 'jsx'

/** Some AIs write Markdown although they were asked for JSX. Until a tag for text arrives, it is read as Markdown. */
const written = (text: string, format: Format): Format =>
  format === 'jsx' && !/^\s*[<{]/.test(text) && !/<\/?[a-z][a-z\d]*[\s/>]/.test(text) ? 'markdown' : format

/**
 * Your own components by name. `Chart` can stand in an answer as `<Chart data={[1, 2]} />`, and
 * `a` or `table` takes the place of that element.
 */
// Each component has its own props, and nothing can check what an AI writes. So `any` is the truth here.
export type Components = { [name: string]: ComponentType<any> | string }

/** A formula in TeX. `block` is true if it stands on its own. */
export interface Formula { tex: string; block: boolean }

export interface StreamingAnswerProps {
  /** The whole text so far. */
  text: string
  /** What the AI writes: Markdown that may hold your components, or JSX tags such as `<p>`. JSX without any tag is read as Markdown. */
  format?: Format
  /** Props come from the AI and hold only plain data. Check them as you would check a form. */
  components?: Components
  /** True while more text is coming. */
  streaming?: boolean
  /** `[1]` in the text becomes a link to the first source. Without a source it stays text. */
  sources?: Source[]
  /** Draws code blocks in your own way. */
  renderCode?: (code: { code: string; language: string; streaming: boolean }) => ReactNode
  /**
   * Offers a chart for a table with numbers, boxes to tick for instructions, and before and after for
   * a patch. Fixed rules in the engine find them, so the AI needs to know nothing about it.
   */
  smart?: boolean | { chart?: boolean; steps?: boolean; changes?: boolean }
  /** Draws formulas, such as `$x^2$` or `$$…$$`, for example with KaTeX. Without it, they stay text. Markdown only. */
  renderMath?: (formula: Formula) => ReactNode
  /**
   * Works out `{…}` in the answer: sums, comparisons, `a ? b : c` and `map` over a list that stands there, also with
   * your components in it. It is read, never run. What it can't work out stays text. Markdown only.
   */
  expressions?: boolean
  /** The level that `#` gets on your page, so that answers fit into its outline. */
  topHeading?: 1 | 2 | 3 | 4 | 5 | 6
  className?: string
}

type Context = Pick<StreamingAnswerProps, 'sources' | 'renderCode' | 'renderMath'> & { topHeading: number; components: Components; pieces: Piece[]; linked?: boolean }

const Missing = ({ name }: { name: string }) => <span className="ai-missing">“{name}” can’t be shown here.</span>

/** An AI can pass props that a component does not expect. Then only that component is missing. */
class Guard extends Component<{ node: object; instead: ReactNode; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  override componentDidUpdate(before: { node: object }) {
    if (this.state.failed && before.node !== this.props.node) this.setState({ failed: false })
  }
  override render() { return this.state.failed ? this.props.instead : this.props.children }
}

const Drawn = ({ formula, render }: { formula: Formula; render: NonNullable<StreamingAnswerProps['renderMath']> }) => render(formula)

/** A formula that is too wide scrolls by itself, and only then the keyboard stops at it. */
function Wide({ children }: { children: ReactNode }) {
  const box = useRef<HTMLSpanElement>(null)
  const [wide, setWide] = useState(false)
  useLayoutEffect(() => {
    const look = () => setWide(box.current!.scrollWidth > box.current!.clientWidth + 1)
    look()
    if (typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(look)
    watch.observe(box.current!)
    return () => watch.disconnect()
  }, [])
  return <span ref={box} className="ai-math" {...(wide && { tabIndex: 0, role: 'group', 'aria-label': 'Formula, scrolls sideways' })}>{children}</span>
}

const INLINE = new Set<Node['type']>(['text', 'strong', 'emphasis', 'struck', 'code', 'link', 'cite', 'break'])

const SIMPLE = { paragraph: 'p', quote: 'blockquote', strong: 'strong', emphasis: 'em', struck: 'del' } as const

function draw(nodes: Node[], context: Context, settled: boolean): ReactNode[] {
  const own = context.components
  const pick = (name: string): ComponentType<any> | string => (Object.hasOwn(own, name) ? own[name]! : name)
  return nodes.map((node, key) => {
    const inside = 'children' in node ? draw(node.children, node.type === 'link' ? { ...context, linked: true } : context, settled) : undefined
    switch (node.type) {
      case 'text': return node.text
      case 'paragraph': case 'quote': case 'strong': case 'emphasis': case 'struck':
        return createElement(pick(SIMPLE[node.type]), { key }, inside)
      case 'heading':
        return createElement(pick(`h${Math.min(6, node.level + context.topHeading - 1)}`), { key, className: `ai-h${node.level}` }, inside)
      case 'code': return createElement(pick('code'), { key }, node.text)
      case 'codeBlock': {
        const { code, language } = node
        if (own.pre || own.code) {
          const className = language && `language-${language}`
          return createElement(pick('pre'), { key }, createElement(pick('code'), { ...(className && { className }) }, code.replace(/\n?$/, '\n')))
        }
        return context.renderCode
          ? <div key={key}>{context.renderCode({ code, language, streaming: !settled && !node.closed })}</div>
          : <CodeBlock key={key} code={code} language={language} />
      }
      case 'bullets': return createElement(pick('ul'), { key, className: classes(node.spaced && 'ai-spaced') }, inside)
      case 'numbers': return createElement(pick('ol'), { key, start: node.first, className: classes(node.spaced && 'ai-spaced') }, inside)
      case 'item':
        return node.task === 'none'
          ? createElement(pick('li'), { key }, inside)
          : createElement(pick('li'), { key, className: `ai-task ai-${node.task}` },
            <Hidden>{node.task === 'done' ? 'Done: ' : 'To do: '}</Hidden>, inside)
      case 'table': {
        const first = node.children[0]
        const heads = first?.type === 'row' && first.header ? 1 : 0
        const parts = [['thead', inside!.slice(0, heads)], ['tbody', inside!.slice(heads)]] as const
        return (
          <div key={key} className="ai-table" tabIndex={0} role="region" aria-label="Table, scrolls sideways">
            {createElement(pick('table'), null, ...parts.map(([name, rows]) => rows.length > 0 && createElement(pick(name), null, rows)))}
          </div>
        )
      }
      case 'row':
        return createElement(pick('tr'), { key }, node.children.map((cell, i) => {
          if (cell.type !== 'cell') return null
          const props = { key: i, style: cell.align && { textAlign: cell.align }, ...(node.header && { scope: 'col' }) }
          return createElement(pick(node.header ? 'th' : 'td'), props, draw(cell.children, context, settled))
        }))
      case 'cell': return null
      case 'link': {
        // Pictures become links too, and an AI can put one inside a link. A page allows no link in a link.
        if (context.linked) return <Fragment key={key}>{inside}</Fragment>
        const href = safeUrl(node.url)
        return href
          ? createElement(pick('a'), { key, href, target: '_blank', rel: 'noopener noreferrer nofollow' }, inside)
          : <span key={key}>{inside}</span>
      }
      case 'cite': {
        const source = context.linked ? undefined : context.sources?.[node.number - 1]
        return source ? <Cite key={key} number={node.number} source={source} /> : node.text
      }
      case 'rule': return createElement(pick('hr'), { key })
      case 'break': return createElement(pick('br'), { key })
      case 'component': {
        const piece = node.name === PIECE ? context.pieces[Number(node.props.n)] : undefined
        if (piece?.type === 'result') return <Fragment key={key}>{draw(piece.nodes, context, settled)}</Fragment>
        if (piece) {
          const formula = <Guard key={key} node={piece} instead={<code>{piece.tex}</code>}><Drawn formula={piece} render={context.renderMath!} /></Guard>
          return piece.block ? <Wide key={key}>{formula}</Wide> : formula
        }
        if (!Object.hasOwn(own, node.name)) return inside!.length > 0 ? <Fragment key={key}>{inside}</Fragment> : <Missing key={key} name={node.name} />
        return (
          <Guard key={key} node={node} instead={<Missing name={node.name} />}>
            {createElement(own[node.name]!, node.props, ...(inside!.length > 0 ? [inside] : []))}
          </Guard>
        )
      }
    }
  })
}

interface Smart { chart: boolean; steps: boolean; changes: boolean }

/** The same nodes with the source of each formula and the result of each calculation as words. */
const inWords = (nodes: Node[], pieces: Piece[]): Node[] => nodes.flatMap((node): Node[] => {
  const piece = node.type === 'component' && node.name === PIECE ? pieces[Number(node.props.n)] : undefined
  if (piece) return piece.type === 'math' ? [{ type: 'text', text: piece.tex }] : inWords(piece.nodes, pieces)
  return 'children' in node ? [{ ...node, children: inWords(node.children, pieces) }] : [node]
})

/** A finished block is the same object every time, so React skips it. */
const BlockView = memo(({ block, chart, steps, changes, ...context }: Context & Smart & { block: Block }) => {
  const { node, view } = block, own = context.components
  // A sum on a line of its own is a paragraph, like a word would be.
  const piece = node.type === 'component' && node.name === PIECE ? context.pieces[Number(node.props.n)] : undefined
  const alone = piece?.type === 'result' && piece.nodes.length > 0 && piece.nodes.every(n => INLINE.has(n.type))
  const plain = () => draw([alone ? { type: 'paragraph', children: [node] } : node], context, block.settled)
  if (view?.type === 'chart' && chart && node.type === 'table') return <TableView node={node} view={view}>{plain()}</TableView>
  if (view?.type === 'changes' && changes && node.type === 'codeBlock' && !own.pre && !own.code && !context.renderCode) {
    return <PatchView code={node.code}>{plain()}</PatchView>
  }
  if (steps && (view?.type === 'steps' || view?.type === 'tasks') && (node.type === 'numbers' || node.type === 'bullets') && !own.li && !own.ol && !own.ul) {
    const items = node.children.flatMap(item => (item.type === 'item' ? [item] : []))
    return (
      <Checklist
        first={node.type === 'numbers' ? node.first : undefined} done={items.map(item => item.task === 'done')}
        items={items.map(item => ({
          // Only the first line names the box. The rest can be long.
          words: wordsOf(inWords(item.children[0]?.type === 'paragraph' ? [item.children[0]] : item.children, context.pieces)).slice(0, 200),
          content: draw(item.children, context, true),
        }))}
      />
    )
  }
  return plain()
})

const NONE: Components = {}

/** Drawing starts again when a component is replaced, not when only the object around them is new. */
function useSame(components: Components): Components {
  const [last, setLast] = useState(components)
  const names = Object.keys(components)
  if (last === components || (names.length === Object.keys(last).length && names.every(n => last[n] === components[n]))) return last
  setLast(components)
  return components
}

/** An answer in Markdown or JSX that looks right while it is still arriving. */
export function StreamingAnswer({
  text, format = 'markdown', components: given = NONE, streaming = false, sources, renderCode, renderMath, expressions = false,
  smart = false, topHeading = 3, className,
}: StreamingAnswerProps) {
  const ready = useEngine()
  const [reader] = useState(() => new Reader())
  useEffect(() => () => reader.close(), [reader])
  const wasStreaming = useRef(false)
  useEffect(() => { if (streaming) wasStreaming.current = true }, [streaming])

  const uses = (view: keyof Smart) => (typeof smart === 'object' ? smart[view] !== false : smart)
  const components = useSame(given)
  const own = Object.keys(components).filter(name => /^[A-Z]/.test(name)).sort()
  const blocks = ready ? reader.read(text, !streaming, written(text, format), own, !!renderMath, expressions) : undefined
  return (
    <div className={classes('ai-answer', className)} aria-busy={streaming}>
      {blocks
        ? blocks.map((block, i) => (
          <BlockView key={i} block={block} chart={uses('chart')} steps={uses('steps')} changes={uses('changes')}
            topHeading={topHeading} components={components} pieces={reader.pieces}
            {...(sources && { sources })} {...(renderCode && { renderCode })} {...(renderMath && { renderMath })} />
        ))
        : <p className="ai-plain">{text}</p>}
      <span role="status" className="ai-hidden">
        {streaming ? 'Writing the answer' : wasStreaming.current ? 'The answer is finished' : ''}
      </span>
    </div>
  )
}

export interface MarkdownProps extends Omit<StreamingAnswerProps, 'text'> { children?: string | null | undefined }

/**
 * The same with the names that `react-markdown` and Streamdown use, so that an assistant built on
 * them needs only another import. Their plugins do not work here.
 */
export const Markdown = ({ children, topHeading = 1, ...rest }: MarkdownProps) =>
  <StreamingAnswer text={children ?? ''} topHeading={topHeading} {...rest} />

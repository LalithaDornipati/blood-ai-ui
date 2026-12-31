import { addProp, type Data, readEntities, readEscapes } from './jsx.ts'

/** What the engine sends. `engine/ops.blood` holds the same numbers. Change both together. */
export const OP = {
  close: 0, text: 1, block: 2, paragraph: 3, heading: 4, codeBlock: 5, bullets: 6, numbers: 7, item: 8,
  quote: 9, table: 10, row: 11, cell: 12, rule: 13, strong: 14, emphasis: 15, struck: 16, code: 17,
  link: 18, cite: 19, break: 20, component: 21, prop: 22, quoted: 23, entity: 24,
} as const

export type Align = 'left' | 'center' | 'right' | undefined

/** One piece of a formatted answer. */
export type Node =
  | { type: 'text'; text: string }
  | { type: 'paragraph' | 'quote' | 'strong' | 'emphasis' | 'struck'; children: Node[] }
  | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; children: Node[] }
  | { type: 'codeBlock'; language: string; code: string; closed: boolean }
  | { type: 'bullets'; spaced: boolean; children: Node[] }
  | { type: 'numbers'; spaced: boolean; first: number; children: Node[] }
  | { type: 'item'; task: 'none' | 'open' | 'done'; children: Node[] }
  | { type: 'table'; children: Node[] }
  | { type: 'row'; header: boolean; children: Node[] }
  | { type: 'cell'; align: Align; children: Node[] }
  | { type: 'code'; text: string }
  | { type: 'link'; url: string; children: Node[] }
  | { type: 'cite'; number: number; text: string }
  | { type: 'rule' | 'break' }
  /** One of the page's own components. The props come from the AI and hold only plain data. */
  | { type: 'component'; name: string; props: Record<string, Data>; children: Node[] }

/** One top-level block. A settled block never changes again, so it needs no new render. */
export interface Block { settled: boolean; node: Node }

const ALIGN = [undefined, 'left', 'center', 'right'] as const
const TASK = ['none', 'open', 'done'] as const

/** Builds the blocks from the flat list of ops, four numbers each. Positions point into `text`. */
export function toBlocks(ops: ArrayLike<number>, text: string): Block[] {
  let at = 0
  /** Entities and texts in braces split a text into parts. Here they become one again. */
  const add = (nodes: Node[], more: string) => {
    const last = nodes.at(-1)
    if (last?.type === 'text') last.text += more
    else if (more !== '') nodes.push({ type: 'text', text: more })
  }
  const inside = (): Node[] => {
    const nodes: Node[] = []
    while (at < ops.length) {
      const kind = ops[at]!, value = ops[at + 1]!, start = ops[at + 2]!, end = ops[at + 3]!
      at += 4
      switch (kind) {
        case OP.close: return nodes
        case OP.text: nodes.push({ type: 'text', text: text.slice(start, end) }); break
        case OP.quoted: add(nodes, readEscapes(text.slice(start, end))); break
        case OP.entity: add(nodes, readEntities(text.slice(start, end))); break
        case OP.paragraph: nodes.push({ type: 'paragraph', children: inside() }); break
        case OP.heading: nodes.push({ type: 'heading', level: value as 1, children: inside() }); break
        case OP.codeBlock: {
          const code = plainText(inside())
          nodes.push({
            type: 'codeBlock', language: text.slice(start, end), closed: (value & 1) === 1,
            code: value & 2 ? code.replace(/^[^\S\n]*\n/, '').trimEnd() : code,
          })
          break
        }
        case OP.bullets: nodes.push({ type: 'bullets', spaced: value === 1, children: inside() }); break
        case OP.numbers: nodes.push({ type: 'numbers', first: value >>> 1, spaced: (value & 1) === 1, children: inside() }); break
        case OP.item: nodes.push({ type: 'item', task: TASK[value] ?? 'none', children: inside() }); break
        case OP.quote: nodes.push({ type: 'quote', children: inside() }); break
        case OP.table: nodes.push({ type: 'table', children: inside() }); break
        case OP.row: nodes.push({ type: 'row', header: value === 1, children: inside() }); break
        case OP.cell: nodes.push({ type: 'cell', align: ALIGN[value], children: inside() }); break
        case OP.rule: nodes.push({ type: 'rule' }); break
        case OP.break: nodes.push({ type: 'break' }); break
        case OP.strong: nodes.push({ type: 'strong', children: inside() }); break
        case OP.emphasis: nodes.push({ type: 'emphasis', children: inside() }); break
        case OP.struck: nodes.push({ type: 'struck', children: inside() }); break
        case OP.code: nodes.push({ type: 'code', text: plainText(inside()) }); break
        case OP.link: {
          const url = text.slice(start, end)
          nodes.push({ type: 'link', url: value === 1 ? readEntities(url) : url, children: inside() })
          break
        }
        case OP.cite: nodes.push({ type: 'cite', number: value, text: text.slice(start, end) }); break
        case OP.component: {
          const props: Record<string, Data> = {}
          while (ops[at] === OP.prop) {
            const form = ops[at + 1]!, name = text.slice(ops[at + 2], ops[at + 3])
            at += 4
            addProp(props, name, form, plainText(inside()))
          }
          nodes.push({ type: 'component', name: text.slice(start, end), props, children: inside() })
          break
        }
        default: throw new Error(`Unknown op ${kind}. Run npm run engine again.`)
      }
    }
    return nodes
  }
  const blocks: Block[] = []
  while (at < ops.length) {
    const settled = ops[at + 1] === 1
    at += 4
    const node = inside()[0]
    if (node) blocks.push({ settled, node })
  }
  return blocks
}

const plainText = (nodes: Node[]): string => nodes.map(n => (n.type === 'text' ? n.text : '')).join('')

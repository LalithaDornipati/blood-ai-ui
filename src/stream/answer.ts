import type { Source } from '../components/Sources.tsx'
import { type AnswerSource, DONE, events, isResponse } from './frames.ts'

/** A tool that the AI uses. */
export interface ToolPart {
  type: 'tool'
  id: string
  name: string
  /** A title from the service, if there is one. */
  title?: string
  /** What the tool was given. Missing while it is still arriving. */
  input?: unknown
  output?: unknown
  error?: string
  /** `asking`: it waits for a yes. `denied`: someone said no. */
  status: 'running' | 'asking' | 'denied' | 'done' | 'failed'
  approval?: { id: string; state: 'open' | 'allowed' | 'denied' | 'expired'; reason?: string }
}

export type AnswerPart = { type: 'thinking'; text: string; active: boolean } | { type: 'text'; text: string } | ToolPart

export type Problem = 'offline' | 'interrupted' | 'busy' | 'limit' | 'tooLong' | 'unknown'

/** One answer in the same form, whichever AI wrote it. Every change makes a new object. */
export interface Answer {
  parts: AnswerPart[]
  sources: Source[]
  state: 'waiting' | 'writing' | 'done' | 'stopped' | 'failed'
  /**
   * Why it ended. `length`: the longest length was reached. `refused`: the AI or a filter said no.
   * `tools`: your app has to run a tool and go on. `paused`: the service wants to be asked to go on.
   */
  end?: 'finished' | 'length' | 'refused' | 'tools' | 'paused'
  /** `message` is what the service said. It is meant for your logs, because it can hold internal details. */
  problem?: { kind: Problem; message?: string; retryIn?: number }
  model?: string
}

export const EMPTY: Answer = { parts: [], sources: [], state: 'waiting' }

type Data = Record<string, unknown>
const isData = (value: unknown): value is Data => typeof value === 'object' && value !== null && !Array.isArray(value)
const dataOf = (value: unknown): Data => (isData(value) ? value : {})
const listOf = (value: unknown): Data[] => (Array.isArray(value) ? value.filter(isData) : [])
const textOf = (value: unknown): string => (typeof value === 'string' ? value : '')

/** Reads the input of a tool. Half-finished JSON stays a text, so that nobody mistakes it for the real input. */
function inputOf(json: string): unknown {
  if (json.trim() === '') return {}
  try { return JSON.parse(json) } catch { return json }
}

const ENDS: Record<string, Answer['end']> = {
  end_turn: 'finished', stop_sequence: 'finished', stop: 'finished', other: 'finished', unknown: 'finished',
  max_tokens: 'length', length: 'length', max_output_tokens: 'length', model_context_window_exceeded: 'length',
  refusal: 'refused', content_filter: 'refused', 'content-filter': 'refused',
  tool_use: 'tools', tool_calls: 'tools', 'tool-calls': 'tools', function_call: 'tools',
  pause_turn: 'paused', compaction: 'paused',
}

/** Finds out what went wrong from the name, the text or the number that the service gave. */
export function problemOf(name: string, message: string, status = 0): Problem {
  const all = `${name} ${message}`.toLowerCase()
  if (/insufficient_quota|billing|usage limit|credit balance/.test(all) || status === 402) return 'limit'
  if (/context_length|request_too_large|prompt is too long|context window/.test(all) || status === 413) return 'tooLong'
  if (/overloaded|rate_limit|rate limit|server_error|api_error|timeout|unavailable/.test(all) || status === 429 || status >= 500) return 'busy'
  return 'unknown'
}

/**
 * Turns events into an answer. Every event says by its own shape who wrote it, so nobody has to
 * name the service, and one stream may even hold several.
 */
export class AnswerReader {
  answer: Answer
  #understood = false
  #ended: Answer['end']
  /** Only a plain text needs no word at its end. */
  #plain = true
  /** The names that a service uses for a part while it arrives, and the tool behind each. */
  #tools = new Map<string, string>()
  #json = new Map<string, string>()
  /** The kind of each open block of Claude, and the sources it names. */
  #blocks = new Map<unknown, { type: string; id: string; cites: number[] }>()
  #beforeStep: AnswerPart[] | undefined
  #count = 0

  constructor(from: Answer = EMPTY) {
    const { end: _, problem: __, ...rest } = from
    this.answer = { ...rest, state: from.parts.length > 0 ? 'writing' : 'waiting' }
  }

  read(event: unknown): void {
    if (typeof event === 'string') { this.#understood = true; this.#text(event); return }
    if (event === DONE) { this.#ended ??= 'finished'; return }
    if (!isData(event)) return
    const known = this.#event(event)
    if (known) { this.#understood = true; this.#plain = false }
  }

  /** Call it when nothing more will come. */
  finish(how: 'over' | 'stopped' | { kind: Problem; message?: string; retryIn?: number } = 'over'): void {
    if (this.answer.state === 'failed') { this.#close(); return }
    this.#thinkingOver()
    if (how === 'stopped') { this.#close(); this.#set({ state: 'stopped' }); return }
    if (how !== 'over') { this.#fail(how); this.#close(); return }
    if (this.answer.state === 'stopped') { this.#close(); return }
    if (!this.#understood) { this.#fail({ kind: 'unknown', message: 'The stream was empty or in an unknown format.' }); return }
    if (!this.#ended && !this.#plain) { this.#fail({ kind: 'interrupted', message: 'The stream has no end.' }); this.#close(); return }
    const end = this.#ended ?? 'finished'
    if (end !== 'tools') this.#close()
    this.#set({ state: 'done', end })
  }

  #set(change: Partial<Answer>) { this.answer = { ...this.answer, ...change } }

  #fail({ kind, message, retryIn }: { kind: Problem; message?: string; retryIn?: number }) {
    const begun = this.answer.parts.some(p => p.type === 'text' && p.text !== '')
    this.#set({
      state: 'failed',
      problem: { kind: begun && kind !== 'limit' && kind !== 'tooLong' ? 'interrupted' : kind, ...(message && { message }), ...(retryIn && { retryIn }) },
    })
  }

  /** Nothing runs any more, so nothing may look as if it did. */
  #close() {
    this.#set({
      parts: this.answer.parts.map((p): AnswerPart => {
        if (p.type !== 'tool' || (p.status !== 'running' && p.status !== 'asking')) return p
        return p.approval?.state === 'open' && p.status === 'asking'
          ? { ...p, approval: { ...p.approval, state: 'expired' } }
          : { ...p, status: 'failed', error: 'It stopped before a result arrived.' }
      }),
    })
  }

  #put(parts: AnswerPart[], goesOn = true) {
    // Whatever ended before, for example to run a tool, goes on now.
    if (goesOn) this.#ended = undefined
    this.#set({ parts, state: 'writing' })
  }

  #thinkingOver() {
    const last = this.answer.parts.at(-1)
    if (last?.type === 'thinking' && last.active) this.#set({ parts: [...this.answer.parts.slice(0, -1), { ...last, active: false }] })
  }

  #text(more: string) {
    if (more === '') return
    this.#thinkingOver()
    const { parts } = this.answer, last = parts.at(-1)
    // Services cut one sentence into several parts, for example around sources.
    this.#put(last?.type === 'text' ? [...parts.slice(0, -1), { ...last, text: last.text + more }] : [...parts, { type: 'text', text: more }])
  }

  #think(more: string, fresh = false) {
    const { parts } = this.answer, last = parts.at(-1)
    if (last?.type === 'thinking') this.#put([...parts.slice(0, -1), { ...last, active: true, text: last.text + (fresh && last.text ? '\n\n' : '') + more }])
    else this.#put([...parts, { type: 'thinking', text: more, active: true }])
  }

  #tool(id: string, change: Partial<Omit<ToolPart, 'type' | 'id'>>) {
    if (id === '') return
    this.#thinkingOver()
    const { parts } = this.answer
    const known = parts.some(p => p.type === 'tool' && p.id === id)
    // A server can ask for a yes and stop there, until your app comes back with the decision.
    this.#put(known ? parts.map(p => (p.type === 'tool' && p.id === id ? { ...p, ...change } : p)) : [...parts, { type: 'tool', id, name: 'tool', status: 'running', ...change }], change.status !== 'asking')
  }

  /** Collects the input of a tool, piece by piece. */
  #input(id: string, more: string) { this.#json.set(id, (this.#json.get(id) ?? '') + more) }

  #inputOver(id: string) {
    const json = this.#json.get(id)
    if (json === undefined) return
    this.#json.delete(id)
    this.#tool(id, { input: inputOf(json) })
  }

  #result(id: string, output: unknown, error?: string) {
    this.#inputOver(id)
    this.#tool(id, error === undefined ? { status: 'done', output } : { status: 'failed', error })
  }

  /** Adds a source and returns its number. The same address keeps its number. */
  #source(url: string, title: string, quote = ''): number {
    if (url === '') return 0
    const { sources } = this.answer, at = sources.findIndex(s => s.url === url)
    if (at >= 0) return at + 1
    this.#set({ sources: [...sources, { url, title: title || url, ...(quote && { quote }) }] })
    return sources.length + 1
  }

  #end(reason: unknown) { if (typeof reason === 'string') this.#ended = ENDS[reason] ?? 'finished' }

  #error(error: unknown) {
    const e = isData(error) ? error : {}
    const message = typeof error === 'string' ? error : textOf(e['message'])
    const status = Number(e['status'] ?? e['statusCode'] ?? e['code']) || 0
    this.#thinkingOver()
    this.#fail({ kind: problemOf(`${textOf(e['type'])} ${textOf(e['code'])}`, message, status), message })
  }

  #model(model: unknown) { if (typeof model === 'string' && model !== '' && model !== this.answer.model) this.#set({ model }) }

  /** Returns whether the event was understood. */
  #event(e: Data): boolean {
    const type = textOf(e['type'])
    if (type.startsWith('response.')) return this.#responses(type.slice(9), e)
    if (Array.isArray(e['choices'])) return this.#completions(e)
    if (e['role'] === 'tool') return this.#toolMessage(e)
    if (e['role'] === 'user') { this.#toolResults(listOf(e['content'])); return true }
    if (type === '' && 'done' in e) return this.#ollama(e)
    if (type === 'error' || (type === '' && e['error'])) {
      const { type: _, ...rest } = e
      this.#error(e['errorText'] ?? e['error'] ?? rest)
      return true
    }
    return /^(?:message_|content_block_)|^ping$/.test(type) ? this.#claude(type, e) : this.#aiSdk(type, e)
  }

  #claude(type: string, e: Data): boolean {
    const index = e['index'], delta = dataOf(e['delta']), block = dataOf(e['content_block'])
    if (type === 'message_start') {
      this.#blocks.clear()
      this.#ended = undefined
      this.#model(dataOf(e['message'])['model'])
    } else if (type === 'content_block_start') {
      const kind = textOf(block['type']), id = textOf(block['id'])
      this.#blocks.set(index, { type: kind, id, cites: [] })
      if (kind === 'text') this.#text(textOf(block['text']))
      else if (kind === 'thinking' || kind === 'redacted_thinking') this.#think(textOf(block['thinking']), true)
      else if (kind.endsWith('tool_use')) {
        const input = dataOf(block['input'])
        this.#tool(id, { name: textOf(block['name']), ...(Object.keys(input).length > 0 && { input }) })
        if (Object.keys(input).length === 0) this.#input(id, '')
      } else if (kind.endsWith('tool_result')) this.#toolResults([block])
    } else if (type === 'content_block_delta') {
      const open = this.#blocks.get(index), kind = textOf(delta['type'])
      if (kind === 'text_delta') this.#text(textOf(delta['text']))
      if (kind === 'thinking_delta') this.#think(textOf(delta['thinking']))
      if (kind === 'input_json_delta' && open) this.#input(open.id, textOf(delta['partial_json']))
      if (kind === 'citations_delta' && open) {
        const cite = dataOf(delta['citation'])
        const number = this.#source(textOf(cite['url']), textOf(cite['title']), textOf(cite['cited_text']))
        if (number > 0 && !open.cites.includes(number)) open.cites.push(number)
      }
    } else if (type === 'content_block_stop') {
      const open = this.#blocks.get(index)
      if (open?.cites.length) this.#text(open.cites.map(n => `[${n}]`).join(''))
      if (open) this.#inputOver(open.id)
      this.#thinkingOver()
    } else if (type === 'message_delta') this.#end(delta['stop_reason'])
    return true
  }

  /** The results of tools as Claude gets and gives them. */
  #toolResults(blocks: Data[]) {
    for (const block of blocks) {
      const kind = textOf(block['type']), content = block['content']
      if (!kind.endsWith('tool_result')) continue
      const code = textOf(dataOf(content)['error_code'])
      const texts = listOf(content)
      const output = texts.length > 0 && texts.every(t => t['type'] === 'text') ? texts.map(t => textOf(t['text'])).join('\n')
        // The pages that were found also hold a long text that only Claude can read.
        : kind === 'web_search_tool_result' ? texts.map(t => ({ title: t['title'], url: t['url'] })) : content
      const failed = block['is_error'] === true || code !== ''
      this.#result(textOf(block['tool_use_id']), typeof output === 'string' ? jsonOr(output) : output, failed ? code || (typeof output === 'string' ? output : '') || 'The tool failed.' : undefined)
    }
  }

  /** `{ role: 'tool' }`, as an app sends a result to OpenAI or Ollama. */
  #toolMessage(e: Data): boolean {
    const name = e['tool_name'] ?? e['name']
    const waiting = this.answer.parts.find(p => p.type === 'tool' && p.status === 'running' && p.name === name)
    const id = textOf(e['tool_call_id']) || (waiting?.type === 'tool' ? waiting.id : '')
    const content = e['content']
    this.#result(id, typeof content === 'string' ? jsonOr(content) : content)
    return id !== ''
  }

  #completions(e: Data): boolean {
    this.#model(e['model'])
    if (e['error']) this.#error(e['error'])
    for (const choice of listOf(e['choices']).slice(0, 1)) {
      const delta = dataOf(choice['delta'] ?? choice['message'])
      const thought = textOf(delta['reasoning_content']) || textOf(delta['reasoning'])
      if (thought) this.#think(thought)
      this.#text(textOf(delta['content']))
      if (delta['refusal']) { this.#text(textOf(delta['refusal'])); this.#ended = 'refused' }
      for (const [i, call] of listOf(delta['tool_calls']).entries()) {
        const key = `${textOf(e['id'])} ${call['index'] ?? i}`, about = dataOf(call['function'])
        let id = this.#tools.get(key)
        const given = textOf(call['id'])
        if (id === undefined || (given && given !== id)) {
          if (id) this.#inputOver(id)
          id = given || `call-${++this.#count}`
          this.#tools.set(key, id)
          this.#tool(id, { name: textOf(about['name']) })
        }
        this.#input(id, textOf(about['arguments']))
      }
      for (const note of listOf(delta['annotations'])) this.#annotation(note)
      if (choice['finish_reason']) {
        for (const id of [...this.#json.keys()]) this.#inputOver(id)
        this.#tools.clear()
        this.#thinkingOver()
        if (this.#ended !== 'refused') this.#end(choice['finish_reason'])
      }
    }
    return true
  }

  #annotation(note: Data) {
    if (note['type'] !== 'url_citation') return
    const about = isData(note['url_citation']) ? note['url_citation'] : note
    this.#source(textOf(about['url']), textOf(about['title']))
  }

  #ollama(e: Data): boolean {
    this.#model(e['model'])
    const message = dataOf(e['message'])
    if (message['thinking']) this.#think(textOf(message['thinking']))
    this.#text(textOf(message['content']) || textOf(e['response']))
    const calls = listOf(message['tool_calls'])
    for (const call of calls) {
      const about = dataOf(call['function'])
      this.#tool(textOf(call['id']) || `call-${++this.#count}`, { name: textOf(about['name']), input: about['arguments'] })
    }
    if (e['done'] === true) {
      this.#thinkingOver()
      const waiting = this.answer.parts.some(p => p.type === 'tool' && p.status === 'running')
      this.#end(waiting ? 'tool_calls' : e['done_reason'] ?? 'stop')
    }
    return true
  }

  #responses(type: string, e: Data): boolean {
    const item = dataOf(e['item']), itemId = textOf(e['item_id']), delta = textOf(e['delta'])
    if (type === 'created') { this.#ended = undefined; this.#model(dataOf(e['response'])['model']) }
    else if (type === 'output_text.delta') this.#text(delta)
    else if (type === 'refusal.delta') { this.#text(delta); this.#ended = 'refused' }
    else if (type === 'reasoning_summary_part.added') this.#think('', true)
    else if (type === 'reasoning_summary_text.delta' || type === 'reasoning_text.delta') this.#think(delta)
    else if (type === 'output_text.annotation.added') this.#annotation(dataOf(e['annotation']))
    else if (/arguments\.delta$/.test(type)) this.#input(this.#tools.get(itemId) ?? itemId, delta)
    else if (type === 'output_item.added' || type === 'output_item.done') this.#item(item, type.endsWith('done'))
    else if (type === 'completed' || type === 'incomplete') {
      const waiting = this.answer.parts.some(p => p.type === 'tool' && (p.status === 'running' || p.status === 'asking'))
      const why = textOf(dataOf(dataOf(e['response'])['incomplete_details'])['reason'])
      this.#thinkingOver()
      if (this.#ended !== 'refused') this.#end(type === 'incomplete' ? why || 'length' : waiting ? 'tool_calls' : 'stop')
    } else if (type === 'failed') this.#error(dataOf(e['response'])['error'])
    return true
  }

  /** One item of an answer from the Responses API. */
  #item(item: Data, over: boolean) {
    const kind = textOf(item['type']), itemId = textOf(item['id']), id = textOf(item['call_id']) || itemId
    if (kind === 'reasoning') { if (over) this.#thinkingOver(); else this.#think('', true); return }
    if (kind === 'function_call_output') { const out = item['output']; this.#result(id, typeof out === 'string' ? jsonOr(out) : out); return }
    if (kind === 'mcp_approval_request') {
      this.#tool(id, { name: textOf(item['name']), input: inputOf(textOf(item['arguments'])), status: 'asking', approval: { id: itemId, state: 'open' } })
      return
    }
    if (!kind.endsWith('_call')) return
    this.#tools.set(itemId, id)
    if (!over) { this.#tool(id, { name: textOf(item['name']) || kind.slice(0, -5) }); return }
    this.#json.delete(id)
    const input = typeof item['arguments'] === 'string' ? inputOf(item['arguments']) : item['action'] ?? item['queries'] ?? item['code'] ?? item['input']
    this.#tool(id, input === undefined ? {} : { input })
    // Your app runs functions. Everything else the service has already done.
    if (kind === 'function_call' || kind === 'custom_tool_call' || kind === 'computer_call' || kind === 'local_shell_call') return
    const error = item['error']
    this.#result(id, item['output'] ?? item['results'] ?? item['outputs'] ?? undefined,
      item['status'] === 'failed' || error ? textOf(error) || textOf(dataOf(error)['message']) || 'The tool failed.' : undefined)
  }

  /** The AI SDK: what its server sends to a page, and what `fullStream` gives on the server. */
  #aiSdk(type: string, e: Data): boolean {
    const id = textOf(e['toolCallId']) || textOf(dataOf(e['toolCall'])['toolCallId'])
    const about = { ...(e['toolName'] ? { name: textOf(e['toolName']) } : {}), ...(e['title'] ? { title: textOf(e['title']) } : {}) }
    switch (type) {
      case 'start': this.#ended = undefined; return true
      case 'start-step': this.#beforeStep = this.answer.parts; return true
      case 'reset-step': if (this.#beforeStep) this.#put(this.#beforeStep); return true
      case 'text-start': case 'text-end': case 'finish-step': case 'message-metadata': case 'file': case 'source-document': return true
      case 'text-delta': this.#text(textOf(e['delta']) || textOf(e['text'])); return true
      case 'reasoning-start': this.#think('', true); return true
      case 'reasoning-delta': this.#think(textOf(e['delta']) || textOf(e['text'])); return true
      case 'reasoning-end': this.#thinkingOver(); return true
      case 'tool-input-start': this.#tool(id || textOf(e['id']), about); return true
      case 'tool-input-delta': case 'tool-input-end': return true
      case 'tool-input-available': case 'tool-call':
        this.#tool(id, { ...about, input: e['input'] })
        return true
      case 'tool-input-error': case 'tool-output-error': case 'tool-error':
        this.#tool(id, { ...about, ...('input' in e && { input: e['input'] }) })
        this.#result(id, undefined, textOf(e['errorText']) || textOf(dataOf(e['error'])['message']) || textOf(e['error']) || 'The tool failed.')
        return true
      case 'tool-output-available': case 'tool-result':
        this.#tool(id, { output: e['output'], status: e['preliminary'] ? 'running' : 'done' })
        return true
      case 'tool-output-denied': this.#decided(id, false); return true
      case 'tool-approval-request':
        if (!e['isAutomatic']) {
          this.#tool(id, { status: 'asking', approval: { id: textOf(e['approvalId']), state: 'open', ...(e['reason'] ? { reason: textOf(e['reason']) } : {}) } })
        }
        return true
      case 'tool-approval-response': {
        const asked = this.answer.parts.find(p => p.type === 'tool' && p.approval?.id === e['approvalId'])
        if (asked?.type === 'tool') this.#decided(asked.id, e['approved'] === true)
        return true
      }
      case 'source-url': case 'source': this.#source(textOf(e['url']), textOf(e['title'])); return true
      case 'finish':
        this.#thinkingOver()
        if (e['finishReason'] === 'error') { if (this.answer.state !== 'failed') this.#fail({ kind: 'unknown' }) } else this.#end(e['finishReason'] ?? 'stop')
        return true
      case 'abort': this.#thinkingOver(); this.#set({ state: 'stopped' }); return true
      default: return type.startsWith('data-')
    }
  }

  #decided(id: string, yes: boolean) {
    const part = this.answer.parts.find(p => p.type === 'tool' && p.id === id)
    if (part?.type !== 'tool') return
    this.#tool(id, { status: yes ? 'running' : 'denied', ...(part.approval && { approval: { ...part.approval, state: yes ? 'allowed' : 'denied' } }) })
  }
}

/** Lists and objects are easier to read when they are not one long line. Everything else stays a text. */
function jsonOr(text: string): unknown {
  if (!/^\s*[[{]/.test(text)) return text
  try { return JSON.parse(text) } catch { return text }
}

/** Seconds until a retry makes sense, from the header of an answer. */
function waitOf(response: Response): number {
  const said = response.headers.get('retry-after') ?? ''
  const wait = Number(said) || (Date.parse(said) - Date.now()) / 1000
  return wait > 0 ? Math.ceil(wait) : 0
}

/**
 * Reads the answer of an AI and yields it again each time something was added. The last one is
 * always `done`, `stopped` or `failed`: nothing is thrown. `from` goes on with an earlier answer.
 */
export async function* readAnswer(
  source: AnswerSource | Promise<AnswerSource> | (() => AnswerSource | Promise<AnswerSource>),
  { signal, from }: { signal?: AbortSignal; from?: Answer } = {},
): AsyncGenerator<Answer> {
  const reader = new AnswerReader(from)
  try {
    const opened = await (typeof source === 'function' ? source() : source)
    if (isResponse(opened) && !opened.ok) {
      const said = jsonOr(await opened.text().catch(() => ''))
      const error = isData(said) ? said['error'] ?? said : said
      const message = typeof error === 'string' ? error : textOf(dataOf(error)['message'])
      const name = `${textOf(dataOf(error)['type'])} ${textOf(dataOf(error)['code'])}`
      reader.finish({ kind: problemOf(name, message, opened.status), message: `${opened.status} ${message}`.trim(), retryIn: waitOf(opened) })
      yield reader.answer
      return
    }
    for await (const some of events(opened, signal)) {
      const before = reader.answer
      for (const event of some) reader.read(event)
      if (reader.answer !== before && !signal?.aborted) yield reader.answer
    }
    reader.finish(signal?.aborted ? 'stopped' : 'over')
  } catch (error) {
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false
    const about = isData(error) ? error : {}
    const message = error instanceof Error ? error.message : String(error)
    reader.finish(signal?.aborted ? 'stopped' : {
      kind: offline ? 'offline' : problemOf(textOf(about['name']), message, Number(about['status']) || 0), message,
    })
  }
  yield reader.answer
}

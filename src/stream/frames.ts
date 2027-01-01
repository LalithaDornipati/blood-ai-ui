/** Where an answer can come from. */
export type AnswerSource =
  /** What `fetch` gives back. */
  | Response
  /** Bytes, texts or events, such as the stream of an SDK. */
  | ReadableStream<unknown> | AsyncIterable<unknown>
  /** What `streamText` of the AI SDK gives back. */
  | { stream: AsyncIterable<unknown> } | { fullStream: AsyncIterable<unknown> }

/** The end that OpenAI and others write as `data: [DONE]`. */
export const DONE = Symbol('done')

/** What stands in one piece from the network. A plain text is a string, everything else an event. */
type Frames = (piece: string, last: boolean) => unknown[]

function parsed(json: string): unknown[] {
  if (json === '[DONE]') return [DONE]
  try { return [JSON.parse(json)] } catch { return [] }
}

/** Splits a text into lines, however the network cuts them. */
function byLines(): (piece: string, last: boolean) => string[] {
  let rest = ''
  return (piece, last) => {
    // A `\r` at the very end may be half of a line end.
    const all = (rest + piece).split(last ? /\r\n|\n|\r/ : /\r\n|\n|\r(?!$)/)
    rest = last ? '' : all.pop()!
    return all
  }
}

const jsonLines = (): Frames => {
  const lines = byLines()
  return (piece, last) => lines(piece, last).flatMap(line => (line.trim() ? parsed(line) : []))
}

const serverEvents = (): Frames => {
  const lines = byLines()
  let data: string[] = []
  const flush = () => { const out = data.length > 0 ? parsed(data.join('\n')) : []; data = []; return out }
  return (piece, last) => {
    const out = lines(piece, last).flatMap(line => {
      if (line === '') return flush()
      if (line.startsWith('data:')) data.push(line.slice(line[5] === ' ' ? 6 : 5))
      return []
    })
    return last ? [...out, ...flush()] : out
  }
}

/** One object over several lines, as a service sends it when nothing was streamed. */
const wholeJson = (): Frames => {
  let all = ''
  return (piece, last) => {
    all += piece
    if (!last) return []
    const whole = parsed(all)
    return whole.length > 0 ? whole : jsonLines()(all, true)
  }
}

/** Chooses how to read the bytes: by the type that the server names, or by how they begin. */
function framesOf(type: string): Frames {
  if (type.includes('event-stream')) return serverEvents()
  if (type.includes('ndjson') || type.includes('jsonl')) return jsonLines()
  if (type.includes('application/json')) return wholeJson()
  if (type.includes('text/plain')) return piece => (piece ? [piece] : [])
  let start = '', chosen: Frames | undefined
  return (piece, last) => {
    if (chosen) return chosen(piece, last)
    start += piece
    if (start.trimStart().length < 6 && !last) return []
    chosen = /^\s*(?:data:|event:|id:|retry:|:)/.test(start) ? serverEvents() : /^\s*\{/.test(start) ? jsonLines() : text => (text ? [text] : [])
    return chosen(start, last)
  }
}

/** Reads one item after the other and lets go of the source at the end, also when someone stops it. */
async function* items(source: ReadableStream<unknown> | AsyncIterable<unknown>, signal?: AbortSignal): AsyncGenerator<unknown> {
  const stream = 'getReader' in source ? source.getReader() : undefined
  const loop = stream ? undefined : (source as AsyncIterable<unknown>)[Symbol.asyncIterator]()
  let stop = () => { /* Set below. */ }
  const stopped = new Promise<undefined>(resolve => { stop = () => resolve(undefined) })
  signal?.addEventListener('abort', stop)
  try {
    while (!signal?.aborted) {
      const next = await Promise.race([stream ? stream.read() : loop!.next(), stopped])
      if (!next || next.done) return
      yield next.value
    }
  } finally {
    signal?.removeEventListener('abort', stop)
    // Not awaited: a source that hangs must not keep the page waiting.
    Promise.resolve(stream ? stream.cancel() : loop!.return?.()).catch(() => { /* It is over already. */ })
  }
}

/** By its shape and not by its class, because each frame of a page has its own classes. */
export const isResponse = (source: AnswerSource): source is Response => 'headers' in source && 'body' in source

/** Yields the events of a source, all of one network piece together. */
export async function* events(source: AnswerSource, signal?: AbortSignal): AsyncGenerator<unknown[]> {
  const type = isResponse(source) ? source.headers.get('content-type') ?? '' : ''
  const body = isResponse(source) ? source.body : 'stream' in source ? source.stream : 'fullStream' in source ? source.fullStream : source
  if (!body) return
  const letters = new TextDecoder(), frames = framesOf(type)
  let bytes = false
  for await (const item of items(body, signal)) {
    if (ArrayBuffer.isView(item)) {
      bytes = true
      const found = frames(letters.decode(item as Uint8Array<ArrayBuffer>, { stream: true }), false)
      if (found.length > 0) yield found
    } else yield [item]
  }
  if (bytes && !signal?.aborted) {
    const found = frames(letters.decode(), true)
    if (found.length > 0) yield found
  }
}

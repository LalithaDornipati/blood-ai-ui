import { convertArrayToReadableStream, MockLanguageModelV4 } from 'ai/test'
import { createUIMessageStreamResponse, isStepCount, streamText, tool, toUIMessageStream } from 'ai'
import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { type Answer, type AnswerSource, readAnswer } from '../src/index.ts'
import { block, inPieces, SERVICES, sse } from './services.ts'

async function all(source: AnswerSource | (() => AnswerSource | Promise<AnswerSource>), options = {}): Promise<Answer[]> {
  const out: Answer[] = []
  for await (const answer of readAnswer(source, options)) out.push(answer)
  return out
}
const last = async (source: Parameters<typeof all>[0], options = {}) => (await all(source, options)).at(-1)!
const events = (...list: unknown[]) => new Response(sse(list), { headers: { 'content-type': 'text/event-stream' } })

const EXPECTED = [
  { type: 'thinking', text: 'Let me look.', active: false },
  { type: 'tool', name: 'get_weather', input: { city: 'Kiel' }, output: { celsius: 9 }, status: 'done' },
  { type: 'text', text: 'It has 9 °C 👍🏽.' },
]

describe.each(SERVICES)('$name', ({ name, type, body }) => {
  it.each([1, 7, 1e6])('gives the same answer in pieces of %d bytes', async size => {
    const answers = await all(new Response(inPieces(body, size), { headers: { 'content-type': type } }))
    const end = answers.at(-1)!
    expect(end).toMatchObject({ state: 'done', end: 'finished', parts: EXPECTED })
    expect(end.parts).toHaveLength(3)
    if (name !== 'AI SDK') expect(end.model).toBe('some-model')
  })
  it('is found without a type, and without a Response', async () => {
    expect(await last(inPieces(body, 5))).toMatchObject({ state: 'done', parts: EXPECTED })
  })
  it('says when the connection breaks', async () => {
    const cut = body.slice(0, body.indexOf('9 °C') - 40)
    const end = await last(new Response(cut, { headers: { 'content-type': type } }))
    expect(end.state).toBe('failed')
    expect(end.parts.every(p => (p.type === 'thinking' ? !p.active : p.type !== 'tool' || p.status !== 'running'))).toBe(true)
  })
})

describe('Claude', () => {
  it('puts the number of a source behind the sentence', async () => {
    const cite = (url: string, title: string) => ({ type: 'citations_delta', citation: { type: 'web_search_result_location', url, title, cited_text: 'So it is.' } })
    const end = await last(events(
      { type: 'message_start', message: { model: 'm' } },
      ...block(0, { type: 'server_tool_use', id: 's1', name: 'web_search', input: {} }, { type: 'input_json_delta', partial_json: '{"query":"rain"}' }),
      ...block(1, { type: 'web_search_tool_result', tool_use_id: 's1', content: [{ type: 'web_search_result', title: 'A', url: 'https://a.b', encrypted_content: 'zzz' }] }),
      ...block(2, { type: 'text', text: '' }, cite('https://a.b', 'A'), { type: 'text_delta', text: 'It rains' }),
      ...block(3, { type: 'text', text: '' }, { type: 'text_delta', text: ' and ' }),
      ...block(4, { type: 'text', text: '' }, { type: 'text_delta', text: 'snows' }, cite('https://c.d', 'C'), cite('https://a.b', 'A')),
      { type: 'message_delta', delta: { stop_reason: 'max_tokens' } },
    ))
    expect(end).toMatchObject({ state: 'done', end: 'length', sources: [{ url: 'https://a.b', title: 'A', quote: 'So it is.' }, { url: 'https://c.d', title: 'C' }] })
    expect(end.parts).toEqual([
      { type: 'tool', id: 's1', name: 'web_search', status: 'done', input: { query: 'rain' }, output: [{ title: 'A', url: 'https://a.b' }] },
      { type: 'text', text: 'It rains[1] and snows[2][1]' },
    ])
  })
  it('waits when your app has to run a tool, and goes on afterwards', async () => {
    const asked = await last(events({ type: 'message_start', message: {} }, ...block(0, { type: 'tool_use', id: 't', name: 'x', input: {} }), { type: 'message_delta', delta: { stop_reason: 'tool_use' } }))
    expect(asked).toMatchObject({ state: 'done', end: 'tools', parts: [{ status: 'running', input: {} }] })
    const more = await last(events({ role: 'user', content: [{ type: 'tool_result', tool_use_id: 't', is_error: true, content: 'No such file' }] },
      { type: 'message_start', message: {} }, ...block(0, { type: 'text', text: 'Sorry.' }), { type: 'message_delta', delta: { stop_reason: 'end_turn' } }), { from: asked })
    expect(more).toMatchObject({ state: 'done', end: 'finished', parts: [{ status: 'failed', error: 'No such file' }, { text: 'Sorry.' }] })
  })
})

describe('OpenAI', () => {
  it('shows tools that the service runs itself', async () => {
    const end = await last(events(
      { type: 'response.created', response: { model: 'm' } },
      { type: 'response.output_item.added', item: { id: 'w', type: 'web_search_call', status: 'in_progress' } },
      { type: 'response.web_search_call.searching', item_id: 'w' },
      { type: 'response.output_item.done', item: { id: 'w', type: 'web_search_call', status: 'completed', action: { type: 'search', query: 'rain' } } },
      { type: 'response.output_text.delta', delta: 'Yes.' },
      { type: 'response.output_text.annotation.added', annotation: { type: 'url_citation', url: 'https://a.b', title: 'A' } },
      { type: 'response.incomplete', response: { incomplete_details: { reason: 'max_output_tokens' } } },
    ))
    expect(end).toMatchObject({ end: 'length', sources: [{ title: 'A' }], parts: [{ name: 'web_search', status: 'done', input: { query: 'rain' } }, { text: 'Yes.' }] })
  })
  it('keeps two tools apart that arrive at once', async () => {
    const part = (tool_calls: object[], finish_reason: string | null = null) => ({ id: 'c', choices: [{ delta: { tool_calls }, finish_reason }] })
    const end = await last(events(
      part([{ index: 0, id: 'a', function: { name: 'one', arguments: '{"n"' } }, { index: 1, id: 'b', function: { name: 'two', arguments: '{"n":2' } }]),
      part([{ index: 1, function: { arguments: '}' } }, { index: 0, function: { arguments: ':1}' } }]), part([], 'tool_calls'),
    ))
    expect(end.parts).toMatchObject([{ id: 'a', name: 'one', input: { n: 1 } }, { id: 'b', name: 'two', input: { n: 2 } }])
  })
  it('reads an answer that was not streamed', async () => {
    const body = JSON.stringify({ id: 'c', object: 'chat.completion', model: 'm', choices: [{ message: { role: 'assistant', content: 'Hi' }, finish_reason: 'stop' }] }, null, 2)
    expect(await last(new Response(body, { headers: { 'content-type': 'application/json' } }))).toMatchObject({ state: 'done', parts: [{ text: 'Hi' }] })
  })
  it('takes a refusal for what it is', async () => {
    expect(await last(events({ choices: [{ delta: { refusal: 'I can’t.' }, finish_reason: null }] }, { choices: [{ delta: {}, finish_reason: 'stop' }] }))).toMatchObject({ end: 'refused' })
  })
})

describe('problems', () => {
  const said = (status: number, body: unknown, headers = {}) => last(new Response(JSON.stringify(body), { status, headers }))
  it('finds the reason', async () => {
    expect((await said(429, { error: { type: 'rate_limit_error', message: 'Slow down' } }, { 'retry-after': '7' })).problem).toEqual({ kind: 'busy', message: '429 Slow down', retryIn: 7 })
    expect((await said(429, { error: { code: 'insufficient_quota', message: 'x' } })).problem?.kind).toBe('limit')
    expect((await said(400, { error: { message: 'You have reached your specified API usage limits.' } })).problem?.kind).toBe('limit')
    expect((await said(400, { error: { code: 'context_length_exceeded' } })).problem?.kind).toBe('tooLong')
    expect((await said(529, {})).problem?.kind).toBe('busy')
    expect((await said(401, 'no')).problem?.kind).toBe('unknown')
  })
  it('keeps what arrived before an error', async () => {
    const end = await last(events({ type: 'message_start', message: {} }, { type: 'content_block_start', index: 0, content_block: { type: 'text', text: 'Half' } }, { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }))
    expect(end).toMatchObject({ state: 'failed', problem: { kind: 'interrupted', message: 'Overloaded' }, parts: [{ text: 'Half' }] })
    expect(await last(events({ error: 'model not found' }))).toMatchObject({ state: 'failed', problem: { kind: 'unknown', message: 'model not found' } })
  })
  it('never throws', async () => {
    expect(await last(() => Promise.reject(new TypeError('Failed to fetch')))).toMatchObject({ state: 'failed', problem: { kind: 'unknown' } })
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    expect(await last(() => Promise.reject(new TypeError('Failed to fetch')))).toMatchObject({ problem: { kind: 'offline' } })
    vi.restoreAllMocks()
    expect(await last(new Response(''))).toMatchObject({ state: 'failed' })
    expect(await last(new Response('<html>Bad gateway</html>', { status: 502 }))).toMatchObject({ problem: { kind: 'busy' } })
    for (const odd of [null, 5, [], {}, { type: 5 }, { type: 'content_block_delta' }, { choices: [null] }, { type: 'response.output_item.added' }, { type: 'tool-output-available' }, { role: 'tool' }, { done: true, message: 'x' }]) {
      expect(['done', 'failed']).toContain((await last((async function* () { yield odd })())).state)
    }
  })
})

describe('other sources', () => {
  it('reads plain text', async () => {
    expect(await last(new Response('{"a"} **b**', { headers: { 'content-type': 'text/plain; charset=utf-8' } }))).toMatchObject({ state: 'done', parts: [{ text: '{"a"} **b**' }] })
    expect(await last(inPieces('Hello 😀', 1))).toMatchObject({ state: 'done', parts: [{ text: 'Hello 😀' }] })
    expect(await last((async function* () { yield 'a'; yield 'b' })())).toMatchObject({ parts: [{ text: 'ab' }] })
  })
  it('stops at once, even when the source hangs', async () => {
    const control = new AbortController()
    const cancel = vi.fn()
    const source = new ReadableStream({ start: c => c.enqueue('Some'), cancel })
    const seen: Answer[] = []
    for await (const answer of readAnswer(source, { signal: control.signal })) { seen.push(answer); setTimeout(() => control.abort(), 5) }
    expect(seen.at(-1)).toMatchObject({ state: 'stopped', parts: [{ text: 'Some' }] })
    expect(cancel).toHaveBeenCalled()
  })
})

describe('the real AI SDK', () => {
  const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } }
  const stream = (...parts: object[]) => ({ stream: convertArrayToReadableStream([{ type: 'stream-start', warnings: [] }, ...parts] as never[]) })
  const run = (needsApproval = false, fails = false) => {
    const steps = [
      stream({ type: 'reasoning-start', id: 'r' }, { type: 'reasoning-delta', id: 'r', delta: 'Let me look.' }, { type: 'reasoning-end', id: 'r' },
        { type: 'tool-call', toolCallId: 't1', toolName: 'get_weather', input: '{"city":"Kiel"}' }, { type: 'finish', finishReason: { unified: 'tool-calls', raw: 'x' }, usage }),
      stream({ type: 'text-start', id: '1' }, { type: 'text-delta', id: '1', delta: 'It has 9 °C 👍🏽.' }, { type: 'text-end', id: '1' },
        { type: 'source', sourceType: 'url', id: 's', url: 'https://a.b', title: 'A' }, { type: 'finish', finishReason: { unified: 'stop', raw: 'x' }, usage }),
    ]
    return streamText({
      model: new MockLanguageModelV4({ doStream: async () => steps.shift()! as never }), prompt: 'x', stopWhen: isStepCount(3), onError: () => { /* Expected. */ },
      tools: { get_weather: tool({ inputSchema: z.object({ city: z.string() }), needsApproval, execute: async () => { if (fails) throw new Error('No signal'); return { celsius: 9 } } }) },
    })
  }
  it('is read on the server and on the page', async () => {
    for (const source of [run(), createUIMessageStreamResponse({ stream: toUIMessageStream({ stream: run().stream, sendSources: true }) })]) {
      expect(await last(source)).toMatchObject({ state: 'done', end: 'finished', parts: EXPECTED, sources: [{ url: 'https://a.b' }] })
    }
  })
  it('shows a tool that failed', async () => {
    expect((await last(run(false, true))).parts[1]).toMatchObject({ status: 'failed', error: 'No signal' })
  })
  it('asks before a tool runs', async () => {
    const end = await last(createUIMessageStreamResponse({ stream: toUIMessageStream({ stream: run(true).stream }) }))
    expect(end).toMatchObject({ state: 'done', end: 'tools' })
    expect(end.parts[1]).toMatchObject({ status: 'asking', input: { city: 'Kiel' }, approval: { state: 'open' } })
  })
})

it('reads the older address of Ollama, which has no messages', async () => {
  const words = [{ response: 'Hel', done: false }, { response: 'lo', done: false }, { response: '', done: true, done_reason: 'stop' }]
  const body = words.map(w => `${JSON.stringify({ model: 'some-model', ...w })}\n`).join('')
  expect(await last(new Response(body, { headers: { 'content-type': 'application/x-ndjson' } })))
    .toMatchObject({ state: 'done', end: 'finished', model: 'some-model', parts: [{ type: 'text', text: 'Hello' }] })
})

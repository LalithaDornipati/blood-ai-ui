/** What each service sends for the same answer: it thinks, looks up a number with a tool, and answers. */
const sse = (events: unknown[], names = false) =>
  events.map(e => `${names ? `event: ${(e as { type: string }).type}\r\n` : ''}data: ${JSON.stringify(e)}\r\n\r\n`).join('')
const lines = (events: unknown[]) => events.map(e => `${JSON.stringify(e)}\n`).join('')

const block = (index: number, content_block: object, ...deltas: object[]) => [
  { type: 'content_block_start', index, content_block },
  ...deltas.map(delta => ({ type: 'content_block_delta', index, delta })),
  { type: 'content_block_stop', index },
]
const claudeCall = [
  { type: 'message_start', message: { id: 'm1', model: 'some-model', content: [] } },
  ...block(0, { type: 'thinking', thinking: '', signature: '' }, { type: 'thinking_delta', thinking: 'Let me ' }, { type: 'thinking_delta', thinking: 'look.' }, { type: 'signature_delta', signature: 'x' }),
  { type: 'ping' },
  ...block(1, { type: 'tool_use', id: 't1', name: 'get_weather', input: {} }, { type: 'input_json_delta', partial_json: '{"city":' }, { type: 'input_json_delta', partial_json: '"Kiel"}' }),
  { type: 'message_delta', delta: { stop_reason: 'tool_use' } },
  { type: 'message_stop' },
]
const claudeAnswer = [
  { type: 'message_start', message: { id: 'm2', model: 'some-model', content: [] } },
  ...block(0, { type: 'text', text: '' }, { type: 'text_delta', text: 'It has ' }, { type: 'text_delta', text: '9 °C 👍🏽.' }),
  { type: 'message_delta', delta: { stop_reason: 'end_turn' } },
  { type: 'message_stop' },
]

const chunk = (id: string, delta: object, finish_reason: string | null = null) =>
  ({ id, object: 'chat.completion.chunk', model: 'some-model', choices: [{ index: 0, delta, finish_reason }] })
const completionsCall = [
  chunk('c1', { role: 'assistant', reasoning_content: 'Let me ' }), chunk('c1', { reasoning_content: 'look.' }),
  chunk('c1', { tool_calls: [{ index: 0, id: 't1', type: 'function', function: { name: 'get_weather', arguments: '' } }] }),
  chunk('c1', { tool_calls: [{ index: 0, function: { arguments: '{"city":' } }] }), chunk('c1', { tool_calls: [{ index: 0, function: { arguments: '"Kiel"}' } }] }),
  chunk('c1', {}, 'tool_calls'),
]
const completionsAnswer = [
  chunk('c2', { content: 'It has ' }), chunk('c2', { content: '9 °C 👍🏽.' }), chunk('c2', {}, 'stop'),
  { id: 'c2', object: 'chat.completion.chunk', model: 'some-model', choices: [], usage: { total_tokens: 9 } },
]

const call = { id: 'f1', type: 'function_call', call_id: 't1', name: 'get_weather' }
const responsesCall = [
  { type: 'response.created', response: { model: 'some-model' } },
  { type: 'response.output_item.added', item: { id: 'r1', type: 'reasoning', summary: [] } },
  { type: 'response.reasoning_summary_part.added', item_id: 'r1' },
  { type: 'response.reasoning_summary_text.delta', item_id: 'r1', delta: 'Let me ' }, { type: 'response.reasoning_summary_text.delta', item_id: 'r1', delta: 'look.' },
  { type: 'response.output_item.done', item: { id: 'r1', type: 'reasoning', summary: [] } },
  { type: 'response.output_item.added', item: { ...call, arguments: '' } },
  { type: 'response.function_call_arguments.delta', item_id: 'f1', delta: '{"city":' }, { type: 'response.function_call_arguments.delta', item_id: 'f1', delta: '"Kiel"}' },
  { type: 'response.output_item.done', item: { ...call, arguments: '{"city":"Kiel"}' } },
  { type: 'response.completed', response: {} },
]
const responsesAnswer = [
  { type: 'response.created', response: { model: 'some-model' } },
  { type: 'response.output_item.added', item: { id: 'x', type: 'message', content: [] } },
  { type: 'response.output_text.delta', delta: 'It has ' }, { type: 'response.output_text.delta', delta: '9 °C 👍🏽.' },
  { type: 'response.output_item.done', item: { id: 'x', type: 'message' } },
  { type: 'response.completed', response: {} },
]

const ollama = (message: object, more = {}) => ({ model: 'some-model', message: { role: 'assistant', content: '', ...message }, done: false, ...more })
const ollamaCall = [
  ollama({ thinking: 'Let me ' }), ollama({ thinking: 'look.' }),
  ollama({ tool_calls: [{ function: { name: 'get_weather', arguments: { city: 'Kiel' } } }] }), ollama({}, { done: true, done_reason: 'stop' }),
]
const ollamaAnswer = [ollama({ content: 'It has ' }), ollama({ content: '9 °C 👍🏽.' }), ollama({}, { done: true, done_reason: 'stop' })]

const aiSdk = [
  { type: 'start', messageId: 'a' }, { type: 'start-step' },
  { type: 'reasoning-start', id: '0' }, { type: 'reasoning-delta', id: '0', delta: 'Let me ' }, { type: 'reasoning-delta', id: '0', delta: 'look.' }, { type: 'reasoning-end', id: '0' },
  { type: 'tool-input-start', toolCallId: 't1', toolName: 'get_weather' }, { type: 'tool-input-delta', toolCallId: 't1', inputTextDelta: '{"city":' },
  { type: 'tool-input-available', toolCallId: 't1', toolName: 'get_weather', input: { city: 'Kiel' } },
  { type: 'tool-output-available', toolCallId: 't1', output: { celsius: 9 } },
  { type: 'finish-step' }, { type: 'start-step' },
  { type: 'text-start', id: '1' }, { type: 'text-delta', id: '1', delta: 'It has ' }, { type: 'text-delta', id: '1', delta: '9 °C 👍🏽.' }, { type: 'text-end', id: '1' },
  { type: 'finish-step' }, { type: 'finish', finishReason: 'stop' },
]

/** The whole stream, as an app would send it that runs the tool on its server. */
export const SERVICES: { name: string; type: string; body: string; thinks: boolean }[] = [
  {
    name: 'Claude', type: 'text/event-stream', thinks: true,
    body: sse([...claudeCall, { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: { celsius: 9 } }] }, ...claudeAnswer], true),
  },
  {
    name: 'OpenAI Chat Completions', type: 'text/event-stream; charset=utf-8', thinks: true,
    body: `${sse([...completionsCall, { role: 'tool', tool_call_id: 't1', content: '{"celsius":9}' }, ...completionsAnswer])}data: [DONE]\n\n`,
  },
  {
    name: 'OpenAI Responses', type: 'text/event-stream', thinks: true,
    body: sse([...responsesCall, { type: 'response.output_item.added', item: { type: 'function_call_output', call_id: 't1', output: '{"celsius":9}' } }, ...responsesAnswer], true),
  },
  { name: 'Ollama', type: 'application/x-ndjson', thinks: true, body: lines([...ollamaCall, { role: 'tool', tool_name: 'get_weather', content: '{"celsius":9}' }, ...ollamaAnswer]) },
  { name: 'AI SDK', type: 'text/event-stream', thinks: true, body: `${sse(aiSdk)}data: [DONE]\n\n` },
]

/** A body that arrives in pieces of `size` bytes. */
export function inPieces(body: string, size: number): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(body)
  let at = 0
  return new ReadableStream({
    pull(control) {
      if (at >= bytes.length) { control.close(); return }
      control.enqueue(bytes.slice(at, at += size))
    },
  })
}
export { block, sse }

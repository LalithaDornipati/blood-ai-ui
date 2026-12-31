import Anthropic from '@anthropic-ai/sdk'
import { type Format, lines, type Moment, type Question, type Service } from './wire.ts'

const COMPONENTS = `
<Note title="Short title">…</Note> for one thing that is easy to get wrong. Its content is Markdown.
<Quiz question="…" options={["…", "…", "…"]} answer={0} why="…" /> when someone wants to test what they know. \`answer\` is the position of the right option and starts at 0.`

const PROMPTS: Record<Format, string> = {
  markdown: `You are a helpful assistant in a chat. Write GitHub-flavoured Markdown.
You can also use these components in your Markdown, each on a line of its own:
${COMPONENTS}
Use them only when they help. Never put them in a code block.`,
  jsx: `You are a helpful assistant in a chat. Write your whole answer as JSX, with no Markdown and no code block around it.
Use the usual tags for text, such as <p>, <h2>, <ul>, <table>, <pre> and <code>. Props can hold only plain data.
You can also use these components:
${COMPONENTS.replace('Its content is Markdown.', 'Its content is JSX.')}`,
}

export const MODELS: Record<Service, string> = { claude: 'claude-opus-5-6', local: 'molmo3' }

let client: Anthropic | undefined

async function* claude({ format, turns }: Question, signal: AbortSignal): AsyncGenerator<Moment> {
  client ??= new Anthropic()
  const stream = client.beta.messages.stream({
    model: MODELS.claude,
    max_tokens: 8000,
    system: PROMPTS[format],
    thinking: { type: 'adaptive', display: 'summarized' },
    output_config: { effort: 'low' },
    // If the model declines a question, the service asks another model by itself.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    messages: turns.map(turn => ({ role: turn.role, content: turn.text })),
  }, { signal })
  for await (const event of stream) {
    if (event.type === 'content_block_start' && event.content_block.type === 'thinking') yield { thought: '' }
    if (event.type !== 'content_block_delta') continue
    if (event.delta.type === 'thinking_delta') yield { thought: event.delta.thinking }
    if (event.delta.type === 'text_delta') yield { text: event.delta.text }
  }
  const { stop_reason, model, usage } = await stream.finalMessage()
  yield { end: stop_reason ?? 'end_turn', model, tokens: usage.output_tokens }
}

async function* local({ format, turns }: Question, signal: AbortSignal): AsyncGenerator<Moment> {
  const answer = await fetch('http://localhost:11434/api/chat', {
    method: 'POST',
    signal,
    body: JSON.stringify({
      model: MODELS.local,
      messages: [{ role: 'system', content: PROMPTS[format] }, ...turns.map(t => ({ role: t.role, content: t.text }))],
      options: { num_predict: 600 },
    }),
  })
  if (!answer.ok) throw new Error(`Ollama answered with ${answer.status}.`)
  for await (const line of lines(answer.body!)) {
    const part = JSON.parse(line) as { message?: { content: string }; done: boolean; done_reason?: string; eval_count?: number; error?: string }
    if (part.error) throw new Error(part.error)
    if (part.message?.content) yield { text: part.message.content }
    if (part.done) yield { end: part.done_reason ?? 'stop', model: MODELS.local, tokens: part.eval_count ?? 0 }
  }
}

function problemOf(error: unknown): Moment {
  if (error instanceof Anthropic.RateLimitError) {
    const wait = Number(error.headers?.get('retry-after'))
    return { problem: 'busy', message: 'Too many questions in a short time.', ...(wait > 0 && { wait }) }
  }
  if (error instanceof Anthropic.AuthenticationError) return { problem: 'unknown', message: 'This computer is not signed in to the Claude API.' }
  if (error instanceof Anthropic.APIConnectionError) return { problem: 'interrupted', message: 'The connection to the AI service dropped.' }
  // A used-up budget is a 402, or a 400 that only its text tells apart from a wrong request.
  const said = error instanceof Anthropic.APIError ? (error.error as { error?: { message?: string } } | undefined)?.error?.message ?? '' : ''
  if (error instanceof Anthropic.APIError && (error.status === 402 || said.includes('usage limits'))) return { problem: 'limit', message: said }
  if (error instanceof Anthropic.APIError) return { problem: (error.status ?? 0) >= 500 ? 'busy' : 'unknown', message: `The AI service answered with ${error.status ?? 'an error'}.` }
  return { problem: 'unknown', message: 'The AI could not be reached.' }
}

/** Asks an AI and hands on every piece as it comes. A failure is the last moment, not an exception. */
export async function* ask(question: Question, signal: AbortSignal): AsyncGenerator<Moment> {
  try { yield* question.service === 'claude' ? claude(question, signal) : local(question, signal) } catch (error) {
    if (signal.aborted) return
    console.error(error instanceof Error ? error.message : error)
    yield problemOf(error)
  }
}

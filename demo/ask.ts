import Anthropic from '@anthropic-ai/sdk'
import { TOOLS, wrongWith } from './cafe.ts'
import type { Decision, Format, Question, Service } from './wire.ts'

const COMPONENTS = `
<Note title="Short title">…</Note> for one thing that is easy to get wrong. Its content is Markdown.
<Quiz question="…" options={["…", "…", "…"]} answer={0} why="…" /> when someone wants to test what they know. \`answer\` is the position of the right option and starts at 0.`

/** It says nothing about charts, checklists or changes: the page finds those by itself. */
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
const MOST_ROUNDS = 6

let client: Anthropic | undefined

/** The tools that wait for a yes. */
const open = new Map<string, (allowed: boolean) => void>()

/** Returns whether somebody was still waiting for this decision. */
export function decide({ id, allowed }: Decision): boolean {
  const go = open.get(id)
  open.delete(id)
  go?.(allowed)
  return go !== undefined
}

function decision(id: string, signal: AbortSignal): Promise<boolean> {
  return new Promise((resolve, reject) => {
    open.set(id, resolve)
    signal.addEventListener('abort', () => { open.delete(id); reject(signal.reason) }, { once: true })
  })
}

/** Yields the events of Claude as they are, and between them what the tools did. */
async function* claude({ format, turns }: Question, signal: AbortSignal): AsyncGenerator<object> {
  client ??= new Anthropic()
  const messages: Anthropic.Beta.BetaMessageParam[] = turns.map(turn => ({ role: turn.role, content: turn.text }))
  for (let round = 0; round < MOST_ROUNDS; round++) {
    const stream = client.beta.messages.stream({
      model: MODELS.claude,
      max_tokens: 8000,
      system: `${PROMPTS[format]}\nYour tools belong to a small café. Use them only for questions about it.`,
      thinking: { type: 'adaptive', display: 'summarized' },
      output_config: { effort: 'low' },
      // If the model declines a question, the service asks another model by itself.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      tools: Object.values(TOOLS).map(tool => tool.about),
      messages,
    }, { signal })
    yield* stream
    const message = await stream.finalMessage()
    if (message.stop_reason !== 'tool_use') return
    const results: Anthropic.Beta.BetaToolResultBlockParam[] = []
    for (const block of message.content) {
      if (block.type !== 'tool_use') continue
      const answer = (content: string, is_error = false) => {
        const result: Anthropic.Beta.BetaToolResultBlockParam = { type: 'tool_result', tool_use_id: block.id, content, is_error }
        results.push(result)
        return { role: 'user', content: [result] }
      }
      const wrong = wrongWith(block.name, block.input)
      if (wrong) { yield answer(wrong, true); continue }
      const tool = TOOLS[block.name]!
      if (tool.asksFirst) {
        const approvalId = crypto.randomUUID()
        const said = decision(approvalId, signal)
        // Somebody can leave before this is awaited. That is no error.
        said.catch(() => { /* It is thrown again below. */ })
        yield { type: 'tool-approval-request', toolCallId: block.id, approvalId }
        const approved = await said
        yield { type: 'tool-approval-response', approvalId, approved }
        // Claude has to know it, too. On the page the answer is already there.
        if (!approved) { answer('The person said no. Nothing was changed.'); continue }
      }
      yield answer(JSON.stringify(tool.run(block.input as Record<string, unknown>)))
    }
    messages.push({ role: 'assistant', content: message.content }, { role: 'user', content: results })
  }
  yield { type: 'message_delta', delta: { stop_reason: 'pause_turn' } }
}

/** The same words that Claude uses for a problem, whether it comes before or in the middle of an answer. */
function problemOf(error: unknown): { status: number; wait: string | null; event: object } {
  const about = error instanceof Anthropic.APIError ? error : undefined
  const signedOut = error instanceof Anthropic.AuthenticationError || (error instanceof Error && error.message.includes('authentication'))
  const body = about?.error as { error?: { type?: string; message?: string } } | undefined
  const said = body?.error?.message ?? (error instanceof Error ? error.message : String(error))
  console.error(said)
  return {
    status: about?.status ?? (signedOut ? 401 : 502),
    wait: about?.headers?.get('retry-after') ?? null,
    event: { type: 'error', error: { type: body?.error?.type ?? 'api_error', message: signedOut ? 'This computer is not signed in to the Claude API.' : said } },
  }
}

const sse = (event: object) => new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`)

/** Asks an AI. The answer is its own stream, as a server would pass it on. */
export async function ask(question: Question, signal: AbortSignal): Promise<Response> {
  if (question.service === 'local') {
    return fetch('http://localhost:11434/api/chat', {
      method: 'POST',
      signal,
      body: JSON.stringify({
        model: MODELS.local,
        messages: [{ role: 'system', content: PROMPTS[question.format] }, ...question.turns.map(t => ({ role: t.role, content: t.text }))],
        options: { num_predict: 600 },
      }),
    })
  }
  const events = claude(question, signal)
  try {
    // A problem at the start still gets its own status.
    let next = await events.next()
    return new Response(new ReadableStream({
      async pull(control) {
        try {
          if (next.done) { control.close(); return }
          control.enqueue(sse(next.value))
          next = await events.next()
        } catch (error) {
          if (!signal.aborted) control.enqueue(sse(problemOf(error).event))
          control.close()
        }
      },
      async cancel() { await events.return(undefined) },
    }), { headers: { 'content-type': 'text/event-stream' } })
  } catch (error) {
    const { status, wait, event } = problemOf(error)
    return Response.json(event, { status, headers: wait ? { 'retry-after': wait } : {} })
  }
}

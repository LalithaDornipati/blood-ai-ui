/** What live.tsx and its server say to each other. */

/** Which AI answers: Claude over the internet, or a model that runs on this computer with Ollama. */
export type Service = 'claude' | 'local'
export type Format = 'markdown' | 'jsx'
export interface Turn { role: 'user' | 'assistant'; text: string }
export interface Question { service: Service; format: Format; turns: Turn[] }

export type Problem = 'offline' | 'busy' | 'limit' | 'tooLong' | 'interrupted' | 'unknown'
/** What happens while an answer arrives. `thought` holds a summary, and is empty when thinking starts. */
export type Moment =
  | { thought: string }
  | { text: string }
  | { end: string; model: string; tokens: number }
  | { problem: Problem; message: string; wait?: number }

/** One line of JSON after the other, however the network cuts them. */
export async function* lines(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader(), letters = new TextDecoder()
  let rest = ''
  try {
    for (;;) {
      const { value, done } = await reader.read()
      const all = (rest + letters.decode(value, { stream: !done })).split('\n')
      rest = done ? '' : all.pop()!
      for (const line of all) if (line) yield line
      if (done) return
    }
  } finally { await reader.cancel().catch(() => { /* It is over already. */ }) }
}

import type { IncomingMessage, ServerResponse } from 'node:http'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { ask, decide } from './ask.ts'
import type { Decision, Question } from './wire.ts'

async function read(request: IncomingMessage): Promise<unknown> {
  let body = ''
  for await (const part of request.setEncoding('utf8')) {
    body += part
    if (body.length > 200_000) throw new Error('Too long')
  }
  return JSON.parse(body)
}

function question(from: unknown): Question {
  const { service, format, turns } = from as Question
  if (!['claude', 'local'].includes(service) || !['markdown', 'jsx'].includes(format) || !Array.isArray(turns) || turns.length === 0) throw new Error('Not a question')
  return { service, format, turns: turns.map(t => ({ role: t.role === 'assistant' ? 'assistant' : 'user', text: String(t.text) })) }
}

/** Other websites in the same browser must not spend this sign-in or say yes to a tool. */
function isOwn(request: IncomingMessage, response: ServerResponse): boolean {
  const { origin, host } = request.headers
  const own = request.method === 'POST' && origin === `http://${host}` && /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host ?? '')
  if (!own) response.writeHead(403).end()
  return own
}

/** Lets live.html talk to an AI. Only in `npm run dev`: the built demo has no server and no key. */
const ai: Plugin = {
  name: 'ask-an-ai',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use('/api/ask', async (request, response) => {
      if (!isOwn(request, response)) return
      const stop = new AbortController()
      response.on('close', () => stop.abort())
      try {
        const asked = question(await read(request))
        const answer = await ask(asked, stop.signal).catch(() => new Response(null, { status: 502 }))
        const headers: Record<string, string> = { 'content-type': answer.headers.get('content-type') ?? 'application/json', 'cache-control': 'no-store' }
        const wait = answer.headers.get('retry-after')
        if (wait) headers['retry-after'] = wait
        response.writeHead(answer.status, headers)
        if (answer.body) for await (const piece of answer.body) response.write(piece)
      } catch { if (!response.headersSent) response.writeHead(400) }
      response.end()
    })
    server.middlewares.use('/api/decide', async (request, response) => {
      if (!isOwn(request, response)) return
      try {
        const { id, allowed } = await read(request) as Decision
        response.writeHead(decide({ id: String(id), allowed: allowed === true }) ? 204 : 410)
      } catch { response.writeHead(400) }
      response.end()
    })
  },
}

// Only the browser tests build live.html, too. They play recorded answers instead of asking an AI.
export default defineConfig(({ mode }) => ({
  plugins: [react(), ai],
  ...(mode === 'test' && { build: { rolldownOptions: { input: ['index.html', 'live.html'].map(page => `${import.meta.dirname}/${page}`) } } }),
}))

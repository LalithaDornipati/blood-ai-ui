import type { IncomingMessage } from 'node:http'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { ask } from './ask.ts'
import type { Question } from './wire.ts'

async function read(request: IncomingMessage): Promise<Question> {
  let body = ''
  for await (const part of request.setEncoding('utf8')) {
    body += part
    if (body.length > 200_000) throw new Error('Too long')
  }
  const { service, format, turns } = JSON.parse(body) as Question
  if (!['claude', 'local'].includes(service) || !['markdown', 'jsx'].includes(format) || !Array.isArray(turns) || turns.length === 0) throw new Error('Not a question')
  return { service, format, turns: turns.map(t => ({ role: t.role === 'assistant' ? 'assistant' : 'user', text: String(t.text) })) }
}

/** Lets live.html talk to an AI. Only in `npm run dev`: the built demo has no server and no key. */
const ai: Plugin = {
  name: 'ask-an-ai',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use('/api/ask', async (request, response) => {
      // Other websites in the same browser must not spend this sign-in.
      const { origin, host } = request.headers
      if (request.method !== 'POST' || origin !== `http://${host}` || !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host ?? '')) {
        response.writeHead(403).end()
        return
      }
      const stop = new AbortController()
      response.on('close', () => stop.abort())
      try {
        const question = await read(request)
        response.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' })
        for await (const moment of ask(question, stop.signal)) response.write(`${JSON.stringify(moment)}\n`)
      } catch { if (!response.headersSent) response.writeHead(400) }
      response.end()
    })
  },
}

export default defineConfig({ plugins: [react(), ai] })

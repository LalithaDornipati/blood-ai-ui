import { useCallback, useEffect, useRef, useState } from 'react'
import { type Answer, EMPTY, readAnswer } from './answer.ts'
import type { AnswerSource } from './frames.ts'

/** A question and its answer. */
export interface Turn { id: number; question: string; answer: Answer }

type Opened = AnswerSource | Promise<AnswerSource>
/** Sends a question to your server and returns its answer, for example from `fetch`. `turns` came before it. */
export type Ask = (question: { text: string; turns: Turn[]; signal: AbortSignal }) => Opened

export interface Chat {
  turns: Turn[]
  /** True while an answer is on its way. */
  busy: boolean
  /** Asks a question. `at` puts it in the place of an earlier turn and drops everything after it. */
  send: (text: string, at?: number) => Promise<Answer>
  /** Goes on with the last answer, for example after your app has run a tool. */
  resume: (open: (signal: AbortSignal) => Opened) => Promise<Answer>
  stop: () => void
}

/** Keeps the questions and answers of a chat. Works with every AI that `readAnswer` can read. */
export function useChat(ask: Ask, start: Turn[] = []): Chat {
  const [turns, setTurns] = useState(start)
  const [busy, setBusy] = useState(false)
  const latest = useRef({ ask, turns })
  latest.current.ask = ask
  const run = useRef<AbortController>(undefined)
  useEffect(() => () => run.current?.abort(), [])

  const change = useCallback((to: Turn[]) => { latest.current.turns = to; setTurns(to) }, [])

  const read = useCallback(async (id: number, open: (signal: AbortSignal) => Opened, from?: Answer) => {
    // Two answers at once would write into each other.
    run.current?.abort()
    const control = new AbortController()
    run.current = control
    setBusy(true)
    let last = from ?? EMPTY
    for await (const answer of readAnswer(() => open(control.signal), { signal: control.signal, ...(from && { from }) })) {
      last = answer
      change(latest.current.turns.map(t => (t.id === id ? { ...t, answer } : t)))
    }
    if (run.current === control) setBusy(false)
    return last
  }, [change])

  const send = useCallback((text: string, at = latest.current.turns.length) => {
    const before = latest.current.turns.slice(0, at)
    const id = Math.max(0, ...latest.current.turns.map(t => t.id)) + 1
    change([...before, { id, question: text, answer: EMPTY }])
    return read(id, signal => latest.current.ask({ text, turns: before, signal }))
  }, [change, read])

  const resume = useCallback(async (open: (signal: AbortSignal) => Opened) => {
    const last = latest.current.turns.at(-1)
    return last ? read(last.id, open, last.answer) : EMPTY
  }, [read])

  const stop = useCallback(() => run.current?.abort(), [])
  return { turns, busy, send, resume, stop }
}

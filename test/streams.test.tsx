import { readFileSync } from 'node:fs'
import { fireEvent, render, screen, within } from '@testing-library/react'
import axe from 'axe-core'
import { beforeAll, describe, expect, it } from 'vitest'
import { type Answer, Assistant, loadEngine, readAnswer } from '../src/index.ts'
import { inPieces } from './services.ts'

/** Whole streams that bench/record.ts kept from the real services, in pieces that cut words and letters. */
async function real(name: string, size = 7): Promise<Answer[]> {
  const type = name.endsWith('.sse') ? 'text/event-stream' : 'application/x-ndjson'
  const all: Answer[] = []
  for await (const a of readAnswer(new Response(inPieces(readFileSync(`test/streams/${name}`, 'utf8'), size), { headers: { 'content-type': type } }))) all.push(a)
  return all
}

const Note = ({ title }: { title?: string }) => <p>{title}</p>
const draw = (answer: Answer) => <Assistant answer={answer} components={{ Note }} />

beforeAll(loadEngine)

describe('real streams', () => {
  it('shows a chart for the table that Claude made from a tool', async () => {
    const end = (await real('claude-table.sse')).at(-1)!
    expect(end).toMatchObject({ state: 'done', end: 'finished', model: 'claude-opus-5-6' })
    expect(end.parts[0]).toMatchObject({ type: 'tool', status: 'done', output: { month: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'] } })
    const { container } = render(draw(end))
    fireEvent.click(screen.getByRole('button', { name: 'Show as chart' }))
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.getAllByRole('slider').map(s => s.getAttribute('aria-valuetext'))).toEqual([expect.stringContaining('€12,310'), expect.stringContaining('2,190')])
    const { violations } = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })
    expect(violations.map(v => v.id)).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: 'Show as table' }))
    expect(screen.getAllByRole('row')).toHaveLength(7)
  })

  it('asks before a tool runs and remembers the yes', async () => {
    const all = await real('claude-asks.sse')
    const asking = all.find(a => a.parts.some(p => p.type === 'tool' && p.status === 'asking'))!
    const { rerender } = render(draw(asking))
    const box = screen.getByRole('region', { name: 'Allow “Set price”?' })
    expect(within(box).getByText('Flat white')).toBeTruthy()
    expect(within(box).getByRole('button', { name: 'Allow' })).toBeTruthy()
    rerender(draw(all.at(-1)!))
    expect(screen.getByText('You allowed this')).toBeTruthy()
    expect(screen.getByText(/now costs €4\.20/)).toBeTruthy()
  })

  it('keeps the question open when the server stops after asking', async () => {
    const all = readFileSync('test/streams/claude-asks.sse', 'utf8')
    let end!: Answer
    for await (const a of readAnswer(new Response(all.slice(0, all.indexOf('data: {"type":"tool-approval-response"')), { headers: { 'content-type': 'text/event-stream' } }))) end = a
    expect(end).toMatchObject({ state: 'done', end: 'tools', parts: [{ status: 'asking', approval: { state: 'open' } }] })
  })

  it('makes a checklist of steps', async () => {
    render(draw((await real('claude-steps.sse')).at(-1)!))
    const ticks = screen.getAllByRole('checkbox')
    expect(ticks).toHaveLength(7)
    fireEvent.click(ticks[0]!)
    expect(screen.getByText('1 of 7 done')).toBeTruthy()
    expect(screen.getByText('Don\'t overwrite or share the wrong key')).toBeTruthy()
  })

  it('shows a patch as before and after', async () => {
    render(draw((await real('claude-patch.sse')).at(-1)!))
    fireEvent.click(screen.getByRole('button', { name: 'Show original text' }))
    expect(screen.getByText(/@@ -1,1 \+1,1 @@/)).toBeTruthy()
  })

  it('does the same for a model on this computer', async () => {
    const end = (await real('ollama.ndjson')).at(-1)!
    expect(end).toMatchObject({ state: 'done', end: 'finished', model: 'molmo3' })
    render(draw(end))
    expect(screen.getAllByRole('checkbox')).toHaveLength(3)
  })

  it('reads the same however the network cuts it', async () => {
    for (const name of ['claude-table.sse', 'claude-asks.sse', 'ollama.ndjson']) {
      const whole = (await real(name, 1e6)).at(-1)
      for (const size of [1, 3, 64]) expect((await real(name, size)).at(-1)).toEqual(whole)
    }
  })
})

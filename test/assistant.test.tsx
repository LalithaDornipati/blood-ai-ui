import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import axe from 'axe-core'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { type Answer, Assistant, type AnswerSource, loadEngine, readAnswer, type ToolPart, useChat } from '../src/index.ts'
import { SERVICES, sse } from './services.ts'

beforeAll(loadEngine)

const answer = (change: Partial<Answer>): Answer => ({ parts: [], sources: [], state: 'done', end: 'finished', ...change })
const tool = (change: Partial<ToolPart> = {}): ToolPart => ({ type: 'tool', id: 't', name: 'delete_file', input: { path: 'a.txt', force: true }, status: 'running', ...change })
const asking = tool({ status: 'asking', approval: { id: 'p', state: 'open' } })

describe('Assistant', () => {
  it.each(SERVICES)('shows an answer of $name', async ({ body, type }) => {
    let end!: Answer
    for await (const a of readAnswer(new Response(body, { headers: { 'content-type': type } }))) end = a
    const { container } = render(<Assistant answer={end} onRetry={() => { /* Nothing. */ }} />)
    expect(screen.getByText(/^Thought for/)).toBeTruthy()
    expect(screen.getByText('Get weather: Kiel')).toBeTruthy()
    expect(screen.getByText('It has 9 °C 👍🏽.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Copy answer' })).toBeTruthy()
    const { violations } = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })
    expect(violations.map(v => v.id)).toEqual([])
  })

  it('shows that it works before anything arrives and between two steps', () => {
    const { rerender } = render(<Assistant answer={answer({ state: 'waiting' })} />)
    expect(screen.getByText('Thinking')).toBeTruthy()
    rerender(<Assistant answer={answer({ state: 'writing', parts: [tool({ status: 'done', output: 1 })] })} />)
    expect(screen.getByText('Thinking')).toBeTruthy()
    rerender(<Assistant answer={answer({ state: 'writing', parts: [tool()] })} />)
    expect(screen.queryByText('Thinking')).toBeNull()
  })

  it('draws formulas and works out calculations when asked to', () => {
    const parts: Answer['parts'] = [{ type: 'text', text: 'With $x^2$ it is {1 + 2}.' }]
    const { container, rerender } = render(<Assistant answer={answer({ parts })} />)
    expect(container.querySelector('.ai-answer p')!.textContent).toBe('With $x^2$ it is {1 + 2}.')
    rerender(<Assistant answer={answer({ parts })} expressions renderMath={({ tex }) => <var>{tex}</var>} />)
    expect(container.querySelector('.ai-answer p')!.innerHTML).toBe('With <var>x^2</var> it is 3.')
  })

  it('puts tools that follow each other into one line', () => {
    render(<Assistant answer={answer({ parts: [tool({ status: 'done' }), tool({ id: 'u', status: 'done' }), { type: 'text', text: 'x' }, tool({ id: 'v', status: 'done' })] })} />)
    expect(screen.getByText('Used 2 tools')).toBeTruthy()
  })

  it('asks, shows all it knows, and tells your server', async () => {
    const onDecide = vi.fn(async () => { /* Fine. */ })
    render(<Assistant answer={answer({ state: 'writing', parts: [asking] })} onDecide={onDecide} />)
    const box = screen.getByRole('region', { name: 'Allow “Delete file”?' })
    expect(within(box).getByText('a.txt')).toBeTruthy()
    expect(within(box).getByText('true')).toBeTruthy()
    await new Promise(done => { setTimeout(done, 450) })
    await userEvent.click(within(box).getByRole('button', { name: 'Allow' }))
    expect(onDecide).toHaveBeenCalledWith(expect.objectContaining({ id: 't' }), true)
    expect(await screen.findByText('You allowed this')).toBeTruthy()
  })

  it('shows input as it is when it is too much for a few facts', () => {
    render(<Assistant answer={answer({ state: 'writing', parts: [{ ...asking, input: { to: ['a', 'b'] } }] })} />)
    expect(screen.getByRole('region', { name: 'Allow “Delete file”?' }).textContent).toContain('"to"')
    render(<Assistant answer={answer({ state: 'writing', parts: [{ ...asking, input: undefined, approval: { id: 'q', state: 'open', reason: 'Costs money' } }] })} />)
    expect(screen.getByText('The AI gave no details.')).toBeTruthy()
    expect(screen.getByText('Costs money')).toBeTruthy()
  })

  it('never shows what the service said about an error', () => {
    const { container } = render(<Assistant answer={answer({ state: 'failed', problem: { kind: 'unknown', message: 'bad key sk-123' } })} />)
    expect(screen.getByRole('alert').textContent).toContain('Something went wrong')
    expect(container.textContent).not.toContain('sk-123')
  })

  it('says why an answer ended early', () => {
    const { rerender } = render(<Assistant answer={answer({ end: 'length', parts: [{ type: 'text', text: 'x' }] })} />)
    expect(screen.getByText(/cut off/)).toBeTruthy()
    rerender(<Assistant answer={{ parts: [], sources: [], state: 'stopped' }} />)
    expect(screen.getByText('You stopped the answer here.')).toBeTruthy()
  })

  it('offers a chart without any help from the AI', () => {
    render(<Assistant answer={answer({ parts: [{ type: 'text', text: '| a | b |\n|-|-|\n| x | 1 |\n| y | 5 |\n| z | 3 |' }] })} />)
    expect(screen.getByRole('button', { name: 'Show as chart' })).toBeTruthy()
  })
})

describe('useChat', () => {
  const text = (words: string): AnswerSource => new Response(sse([{ choices: [{ delta: { content: words }, finish_reason: 'stop' }] }]), { headers: { 'content-type': 'text/event-stream' } })
  it('keeps the questions and answers', async () => {
    const ask = vi.fn(({ text: t }: { text: string }) => text(`About ${t}`))
    const { result } = renderHook(() => useChat(ask))
    await act(() => result.current.send('one'))
    await act(() => result.current.send('two'))
    expect(result.current.turns.map(t => [t.question, t.answer.parts[0]])).toMatchObject([['one', { text: 'About one' }], ['two', { text: 'About two' }]])
    expect(ask.mock.lastCall![0]).toMatchObject({ text: 'two', turns: [{ question: 'one' }] })
    await act(() => result.current.send('new', 0))
    expect(result.current.turns).toMatchObject([{ question: 'new' }])
    expect(result.current.busy).toBe(false)
    await act(() => result.current.resume(() => text(' and more')))
    expect(result.current.turns[0]!.answer.parts).toEqual([{ type: 'text', text: 'About new and more' }])
  })

  it('stops the old answer when a new question comes', async () => {
    const hang = () => new ReadableStream({ start: c => c.enqueue('Half') })
    let first = true
    const { result } = renderHook(() => useChat(() => { if (first) { first = false; return hang() } return text('Done') }))
    act(() => { void result.current.send('one') })
    await waitFor(() => expect(result.current.turns[0]!.answer.parts).toHaveLength(1))
    expect(result.current.busy).toBe(true)
    await act(() => result.current.send('two'))
    expect(result.current.turns.map(t => t.answer.state)).toEqual(['stopped', 'done'])
    expect(result.current.busy).toBe(false)
  })

  it('can be stopped', async () => {
    const { result } = renderHook(() => useChat(() => new ReadableStream({ start: c => c.enqueue('Half') })))
    act(() => { void result.current.send('one') })
    await waitFor(() => expect(result.current.turns[0]!.answer.parts).toHaveLength(1))
    act(() => result.current.stop())
    await waitFor(() => expect(result.current.turns[0]!.answer.state).toBe('stopped'))
    expect(result.current.busy).toBe(false)
    fireEvent.click(document.body)
  })
})

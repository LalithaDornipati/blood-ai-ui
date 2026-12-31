import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import axe from 'axe-core'
import { useState } from 'react'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import {
  Approval, loadEngine, MessageActions, Plan, PromptBox, Queue, ToolCall, ToolGroup, UserMessage, type QueuedMessage, type ToolCallProps,
} from '../src/index.ts'

beforeAll(() => loadEngine())
const button = (name: string | RegExp) => screen.getByRole('button', { name })
const pressed = (name: string) => button(name).getAttribute('aria-pressed')

describe('MessageActions', () => {
  it('copies the answer and says so', async () => {
    const user = userEvent.setup()
    render(<MessageActions text="**All** of it" />)
    await user.click(button('Copy answer'))
    expect(await navigator.clipboard.readText()).toBe('**All** of it')
    expect(screen.getAllByRole('status').map(s => s.textContent)).toContain('Copied')
  })

  it('rates, asks why and sends the reason', async () => {
    const rate = vi.fn()
    render(<MessageActions text="a" onRate={rate} />)
    await userEvent.click(button('Bad answer'))
    expect(rate).toHaveBeenLastCalledWith('bad', { version: 0 })
    expect(button('Bad answer').getAttribute('aria-expanded')).toBe('true')
    await userEvent.type(screen.getByRole('textbox', { name: 'Something else' }), 'Wrong file{Enter}')
    expect(rate).toHaveBeenLastCalledWith('bad', { version: 0, reason: 'Wrong file' })
    expect(await screen.findByText('Thank you.')).toBeTruthy()
    expect(document.activeElement).toBe(button('Bad answer'))
    await userEvent.click(button('Bad answer'))
    expect(rate).toHaveBeenLastCalledWith(null, { version: 0 })
    expect(pressed('Bad answer')).toBe('false')
  })

  it('takes a rating back when it could not be saved, and keeps a reason that was not sent', async () => {
    const rate = vi.fn().mockRejectedValueOnce(new Error()).mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error())
    render(<MessageActions text="a" onRate={rate} />)
    await userEvent.click(button('Good answer'))
    expect(await screen.findByText('Your rating was not saved.')).toBeTruthy()
    expect(pressed('Good answer')).toBe('false')
    await userEvent.click(button('Bad answer'))
    await userEvent.type(screen.getByRole('textbox'), 'Too short{Enter}')
    expect(await screen.findByText('Your reason was not sent.')).toBeTruthy()
    expect(screen.getByRole<HTMLInputElement>('textbox').value).toBe('Too short')
  })

  it('remembers a rating for each version', async () => {
    function Answer() {
      const [version, setVersion] = useState(1)
      return <MessageActions text="a" onRate={() => {}} versions={2} version={version} onVersionChange={setVersion} />
    }
    render(<Answer />)
    await userEvent.click(button('Good answer'))
    await userEvent.click(button('Previous version'))
    expect(screen.getByText('1 of 2', { exact: false })).toBeTruthy()
    expect(pressed('Good answer')).toBe('false')
    await userEvent.click(button('Previous version'))
    await userEvent.click(button('Next version'))
    expect(pressed('Good answer')).toBe('true')
  })

  it('is one stop for the Tab key and uses the arrow keys inside', async () => {
    render(<><MessageActions text="a" onRate={() => {}} onRetry={() => {}} /><button>after</button></>)
    await userEvent.tab()
    expect(document.activeElement).toBe(button('Copy answer'))
    await userEvent.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(button('Write a new answer'))
    await userEvent.keyboard('{Home}{ArrowLeft}')
    expect(document.activeElement).toBe(button('Bad answer'))
    await userEvent.tab()
    expect(document.activeElement).toBe(button('after'))
    await userEvent.tab({ shift: true })
    expect(document.activeElement).toBe(button('Bad answer'))
  })
})

describe('UserMessage', () => {
  const field = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Edit your message' })

  it('edits, sends and gives the keyboard back', async () => {
    const edit = vi.fn()
    render(<UserMessage text="Hello" onEdit={edit} />)
    await userEvent.click(button('Edit message'))
    expect(document.activeElement).toBe(field())
    await userEvent.keyboard(' you{Enter}')
    expect(edit).toHaveBeenCalledExactlyOnceWith('Hello you')
    await waitFor(() => expect(document.activeElement).toBe(button('Edit message')))
  })

  it('changes nothing on Escape and starts from the original again', async () => {
    const edit = vi.fn()
    render(<UserMessage text="Hello" onEdit={edit} />)
    await userEvent.click(button('Edit message'))
    await userEvent.keyboard('xxx{Escape}')
    expect(edit).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(button('Edit message'))
    await userEvent.click(button('Edit message'))
    expect(field().value).toBe('Hello')
  })

  it('keeps the text when sending fails, and sends nothing empty', async () => {
    const edit = vi.fn(() => Promise.reject(new Error('offline')))
    render(<UserMessage text="Hi" onEdit={edit} />)
    await userEvent.click(button('Edit message'))
    await userEvent.clear(field())
    await userEvent.type(field(), '  {Enter}')
    expect(edit).not.toHaveBeenCalled()
    await userEvent.type(field(), 'again{Enter}')
    expect((await screen.findByRole('alert')).textContent).toBe('Your message was not sent.')
    expect(field().value.trim()).toBe('again')
  })
})

describe('ToolCall and ToolGroup', () => {
  const done = (title: string, duration?: number): ToolCallProps => ({ title, status: 'done', ...(duration !== undefined && { duration }) })
  const group = (container: HTMLElement) => container.querySelector<HTMLDetailsElement>('details.ai-group')!

  it('shows how long a step took', () => {
    const { rerender, container } = render(<ToolCall title="Read" status="done" duration={0.42} />)
    const time = () => container.querySelector('.ai-time')?.textContent
    expect(time()).toBe('0.4 s')
    rerender(<ToolCall title="Read" status="done" duration={9.96} />)
    expect(time()).toBe('10 s')
    rerender(<ToolCall title="Read" status="done" duration={59.8} />)
    expect(time()).toBe('1 min')
    rerender(<ToolCall title="Read" status="done" />)
    expect(time()).toBeUndefined()
  })

  it('tries a failed step again and keeps the keyboard on it', async () => {
    function Step() {
      const [status, setStatus] = useState<'failed' | 'running'>('failed')
      return <ToolCall title="Test" status={status} input="npm test" error="No network." onRetry={() => setStatus('running')} />
    }
    render(<Step />)
    await userEvent.click(button('Try again: Test'))
    expect(screen.queryByText('No network.')).toBeNull()
    expect(document.activeElement?.tagName).toBe('SUMMARY')
  })

  it('shows one step without a group, and sums up several', () => {
    const { container, rerender } = render(<ToolGroup calls={[done('One')]} />)
    expect(group(container)).toBeNull()
    rerender(<ToolGroup calls={[done('One', 1), { title: 'Two', status: 'running' }]} />)
    expect(group(container).querySelector('summary')!.textContent).toBe('Two')
    rerender(<ToolGroup calls={[done('One', 1), { title: 'Two', status: 'failed', duration: 2 }, done('Three', 0.5)]} />)
    expect(group(container).querySelector('summary')!.textContent).toBe('Used 3 tools, 1 failed3.5 s')
    expect(group(container).open).toBe(false)
  })

  it('stays open when a step inside it is tried again', async () => {
    function Steps() {
      const [status, setStatus] = useState<'failed' | 'running'>('failed')
      return <ToolGroup calls={[done('One'), { title: 'Two', status, error: 'No.', onRetry: () => setStatus('running') }]} />
    }
    const { container } = render(<Steps />)
    await userEvent.click(button('Try again: Two'))
    expect(group(container).open).toBe(true)
    expect(document.activeElement?.textContent).toContain('Two')
  })

  it('opens when the last step failed, but not against the person', async () => {
    const calls: ToolCallProps[] = [done('One'), { title: 'Two', status: 'failed', error: 'No.' }]
    const { container, rerender } = render(<ToolGroup calls={calls} />)
    expect(group(container).open).toBe(true)
    await act(async () => { group(container).open = false; fireEvent(group(container), new Event('toggle')) })
    rerender(<ToolGroup calls={[...calls]} />)
    expect(group(container).open).toBe(false)
  })
})

describe('Approval for later', () => {
  it('offers it, except for things that can’t be undone', async () => {
    const always = { label: 'Always allow changes in src', onAllow: vi.fn() }
    const props = { title: 'Change?', allowLabel: 'Change', always, onAllow: () => {}, onDeny: () => {} }
    const { rerender } = render(<Approval {...props} state="open" />)
    await new Promise(r => setTimeout(r, 420))
    await userEvent.click(button(always.label))
    expect(always.onAllow).toHaveBeenCalledTimes(1)
    rerender(<Approval {...props} state="always" />)
    expect(document.activeElement?.textContent).toBe('You allowed this from now on')
    rerender(<Approval {...props} state="open" danger />)
    expect(screen.queryByRole('button', { name: always.label })).toBeNull()
  })
})

describe('Plan', () => {
  it('tells the current step, also when it is closed', () => {
    const { container, rerender } = render(<Plan open={false} steps={[{ title: 'Read', state: 'done' }, { title: 'Write', state: 'now' }, { title: 'Test', state: 'next' }]} />)
    expect(container.querySelector('summary')!.textContent).toBe('PlanWrite1 of 3 done')
    expect(screen.getByRole('status').textContent).toBe('Step 2 of 3: Write')
    expect(container.querySelector('[aria-current=step]')!.textContent).toContain('Write')
    rerender(<Plan open={false} steps={[{ title: 'Read', state: 'done' }]} />)
    expect(screen.getByRole('status').textContent).toBe('The plan is finished')
  })
})

describe('Queue and PromptBox', () => {
  it('sends while busy only when a queue is allowed', async () => {
    const send = vi.fn(), stop = vi.fn()
    render(<PromptBox busy queue onSend={send} onStop={stop} />)
    expect(screen.queryByRole('button', { name: /Send/ })).toBeNull()
    await userEvent.type(screen.getByRole('textbox'), 'and then?')
    expect(button('Stop the answer')).toBeTruthy()
    await userEvent.click(button('Send after this answer'))
    expect(send).toHaveBeenCalledExactlyOnceWith({ text: 'and then?', files: [] })
    expect(document.activeElement).toBe(screen.getByRole('textbox'))
  })

  it('moves the keyboard to the next message after one was removed', async () => {
    const empty = vi.fn(), now = vi.fn()
    function Waiting() {
      const [items, setItems] = useState<QueuedMessage[]>([{ id: 1, text: 'one' }, { id: 2, text: 'two' }, { id: 3, text: '', files: ['a.txt'] }])
      return <Queue items={items} onRemove={id => setItems(items.filter(i => i.id !== id))} onSendNow={now} onEmpty={empty} />
    }
    render(<Waiting />)
    expect(screen.getByText('a.txt')).toBeTruthy()
    await userEvent.click(button('Send now: two'))
    expect(now).toHaveBeenCalledWith(2)
    await userEvent.click(button('Don’t send: one'))
    expect(document.activeElement).toBe(button('Don’t send: two'))
    await userEvent.click(button('Don’t send: files'))
    expect(document.activeElement).toBe(button('Don’t send: two'))
    expect(empty).not.toHaveBeenCalled()
    await userEvent.keyboard('{Enter}')
    expect(empty).toHaveBeenCalledTimes(1)
  })
})

it('has no accessibility problems that axe can find in the newer components', async () => {
  const { container } = render(
    <main>
      <h1>Chat</h1>
      <UserMessage text="Hello" files={['a.txt']} onEdit={() => {}} versions={2} version={1} onVersionChange={() => {}} />
      <UserMessage text="Edit me" onEdit={() => {}} />
      <Plan steps={[{ title: 'Read', state: 'done' }, { title: 'Write', state: 'now' }, { title: 'Test', state: 'skipped', note: 'No tests.' }]} />
      <ToolGroup calls={[{ title: 'One', status: 'done', output: 'x' }, { title: 'Two', status: 'failed', error: 'No.', onRetry: () => {} }]} />
      <MessageActions text="a" onRate={() => {}} onRetry={() => {}} versions={2} onVersionChange={() => {}} />
      <Queue items={[{ id: 1, text: 'one' }]} onRemove={() => {}} onSendNow={() => {}} />
      <PromptBox busy queue value="next" onSend={() => {}} onStop={() => {}} />
    </main>,
  )
  await userEvent.click(button('Bad answer'))
  await userEvent.click(screen.getAllByRole('button', { name: 'Edit message' })[1]!)
  const { violations } = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })
  expect(violations.map(v => `${v.id}: ${v.nodes.map(n => n.html).join(' ')}`)).toEqual([])
})

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import axe from 'axe-core'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import {
  Approval, CodeBlock, CodeChanges, ErrorNotice, PromptBox, Sources, StreamingAnswer, Thinking, ToolCall, loadEngine,
} from '../src/index.ts'

beforeAll(() => loadEngine())

const box = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Message' })

describe('PromptBox', () => {
  it('sends on Enter and starts a new line on Shift+Enter', async () => {
    const send = vi.fn()
    render(<PromptBox onSend={send} />)
    await userEvent.type(box(), 'one{Shift>}{Enter}{/Shift}two{Enter}')
    expect(send).toHaveBeenCalledExactlyOnceWith({ text: 'one\ntwo', files: [] })
    expect(box().value).toBe('')
  })

  it('does not send when Enter picks a word in a Japanese keyboard', async () => {
    const send = vi.fn()
    render(<PromptBox onSend={send} />)
    await userEvent.type(box(), 'にほん')
    fireEvent.keyDown(box(), { key: 'Enter', isComposing: true })
    fireEvent.keyDown(box(), { key: 'Enter', keyCode: 229 })
    expect(send).not.toHaveBeenCalled()
  })

  it('sends nothing when there is only space', async () => {
    const send = vi.fn()
    render(<PromptBox onSend={send} />)
    await userEvent.type(box(), '   {Enter}')
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(send).not.toHaveBeenCalled()
  })

  it('gives the text and files back when sending fails', async () => {
    render(<PromptBox onSend={() => Promise.reject(new Error('offline'))} files={{}} />)
    await userEvent.upload(document.querySelector('input[type=file]')!, new File(['x'], 'a.txt'))
    await userEvent.type(box(), 'important{Enter}')
    await waitFor(() => expect(box().value).toBe('important'))
    expect(screen.getByRole('alert').textContent).toBe('Your message was not sent.')
    expect(screen.getByText('a.txt')).toBeTruthy()
  })

  it('keeps what was written while a failed message was on its way', async () => {
    let fail = () => {}
    render(<PromptBox onSend={() => new Promise((_, no) => { fail = () => no(new Error()) })} />)
    await userEvent.type(box(), 'first{Enter}second')
    await act(async () => fail())
    expect(box().value).toBe('second')
  })

  it('stops with the button or Escape and does not send while busy', async () => {
    const send = vi.fn(), stop = vi.fn()
    render(<PromptBox onSend={send} onStop={stop} busy />)
    await userEvent.type(box(), 'next{Enter}{Escape}')
    await userEvent.click(screen.getByRole('button', { name: 'Stop the answer' }))
    expect(send).not.toHaveBeenCalled()
    expect(stop).toHaveBeenCalledTimes(2)
    expect(box().value).toBe('next')
  })

  it('says which dropped files it did not take, and why', () => {
    render(<PromptBox onSend={() => {}} files={{ accept: '.csv,image/*', most: 1, largest: 1000 }} />)
    fireEvent.drop(box().form!, { dataTransfer: { types: ['Files'], files: [
      new File(['x'], 'ok.csv'), new File(['x'], 'run.exe'), new File(['x'.repeat(2000)], 'big.png', { type: 'image/png' }), new File(['x'], 'two.CSV'),
    ] } })
    expect(screen.getByRole('list', { name: 'Files to send' }).textContent).toContain('ok.csv')
    expect(screen.getByRole('alert').textContent).toBe(
      'This kind of file can’t be used: run.exe. Larger than 1 KB: big.png. Only 1 file at a time. Not added: two.CSV.')
  })
})

describe('StreamingAnswer', () => {
  it('never shows half a mark while the text arrives', () => {
    const text = 'This is **very important** and `code` and [a link](https://example.com).'
    const { container, rerender } = render(<StreamingAnswer text="" streaming />)
    for (let i = 1; i <= text.length; i++) {
      rerender(<StreamingAnswer text={text.slice(0, i)} streaming />)
      expect(container.querySelector('p')?.textContent ?? '').not.toMatch(/[*`[\]()]/)
    }
    rerender(<StreamingAnswer text={text} />)
    expect(container.querySelector('strong')?.textContent).toBe('very important')
    expect(screen.getByRole('link', { name: 'a link' }).getAttribute('href')).toBe('https://example.com/')
    expect(screen.getByRole('status').textContent).toBe('The answer is finished')
  })

  it('keeps the elements of finished blocks, so that selected text stays selected', () => {
    const { container, rerender } = render(<StreamingAnswer text={'First.\n\nSecond.\n\nThi'} streaming />)
    const first = container.querySelector('p')
    rerender(<StreamingAnswer text={'First.\n\nSecond.\n\nThird is longer.'} streaming />)
    expect(container.querySelector('p')).toBe(first)
  })

  it('does not run or load anything that an answer contains', () => {
    const { container } = render(<StreamingAnswer text={
      '[a](javascript:alert(1)) [b](data:text/html,x) [c](JaVaScRiPt:x) ![d](https://track.example/x.png) <img src=x onerror=alert(1)> <script>x</script>'
    } />)
    expect(container.querySelectorAll('img, script, iframe')).toHaveLength(0)
    expect([...container.querySelectorAll('a')].map(a => a.getAttribute('href'))).toEqual(['https://track.example/x.png'])
    expect(container.textContent).toContain('<img src=x onerror=alert(1)>')
  })

  it('turns [1] into a source only when there is one', () => {
    const { container } = render(<StreamingAnswer text="Yes [1], no [7], and `a[1]`." sources={[{ title: 'Proof', url: 'https://example.com' }]} />)
    expect(screen.getByRole('button', { name: 'Source 1: Proof' })).toBeTruthy()
    expect(container.querySelectorAll('.ai-cite')).toHaveLength(1)
    expect(container.textContent).toContain('[7]')
  })

  it('starts again when the text was replaced', () => {
    const { container, rerender } = render(<StreamingAnswer text="Old text" streaming />)
    rerender(<StreamingAnswer text="# New" />)
    expect(container.querySelector('h3')?.textContent).toBe('New')
    expect(container.textContent).not.toContain('Old')
  })
})

describe('CodeBlock and CodeChanges', () => {
  it('copies the exact code', async () => {
    const user = userEvent.setup()
    render(<CodeBlock code={'let a = 1\n\n  b()\n'} language="ts" />)
    await user.click(screen.getByRole('button', { name: /Copy/ }))
    expect(await navigator.clipboard.readText()).toBe('let a = 1\n\n  b()')
    expect(screen.getByRole('button', { name: /Copied/ })).toBeTruthy()
  })

  it('hides long unchanged parts and shows them on request', async () => {
    const lines = Array.from({ length: 30 }, (_, i) => `line ${i}`)
    const { container } = render(<CodeChanges before={lines.join('\n')} after={lines.with(2, 'changed').join('\n')} name="a.txt" />)
    expect(container.querySelectorAll('.ai-line')).toHaveLength(7)
    await userEvent.click(screen.getByRole('button', { name: 'Show 24 unchanged lines' }))
    expect(container.querySelectorAll('.ai-line')).toHaveLength(31)
    expect(document.activeElement?.tagName).toBe('PRE')
    expect(screen.getByText('1 added, 1 removed')).toBeTruthy()
  })
})

describe('Approval', () => {
  const later = () => new Promise(r => setTimeout(r, 420))

  it('ignores a click that comes too soon, then runs once', async () => {
    const allow = vi.fn(() => new Promise<void>(() => {}))
    render(<Approval title="Delete?" allowLabel="Delete" state="open" onAllow={allow} onDeny={() => {}} />)
    const button = screen.getByRole('button', { name: 'Delete' })
    await userEvent.click(button)
    expect(allow).not.toHaveBeenCalled()
    await later()
    await userEvent.dblClick(button)
    expect(allow).toHaveBeenCalledTimes(1)
  })

  it('moves the keyboard to the outcome', async () => {
    const props = { title: 'Send?', allowLabel: 'Send', onAllow: () => {}, onDeny: () => {} }
    const { rerender } = render(<Approval {...props} state="open" />)
    await later()
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    rerender(<Approval {...props} state="allowed" />)
    expect(document.activeElement?.textContent).toBe('You allowed this')
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('stays open and says so when the action fails', async () => {
    render(<Approval title="Send?" allowLabel="Send" state="open" onAllow={() => Promise.reject(new Error())} onDeny={() => {}} />)
    await later()
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect((await screen.findByRole('alert')).textContent).toBe('That didn’t work. Nothing is confirmed yet.')
    expect(screen.getByRole('button', { name: 'Send' }).getAttribute('aria-disabled')).toBe('false')
  })
})

describe('Thinking, ToolCall and ErrorNotice', () => {
  it('shows a failed tool without a click', () => {
    render(<ToolCall title="Read a.ts" status="failed" input={{ path: 'a.ts' }} error="The file is gone." />)
    expect(screen.getByText('The file is gone.').closest('details')).toBeNull()
  })

  it('counts down before it lets someone try again', () => {
    vi.useFakeTimers()
    try {
      const retry = vi.fn()
      render(<ErrorNotice problem="busy" onRetry={retry} retryIn={2} />)
      fireEvent.click(screen.getByRole('button', { name: 'Try again in 2 s' }))
      expect(retry).not.toHaveBeenCalled()
      act(() => { vi.advanceTimersByTime(2100) })
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
      expect(retry).toHaveBeenCalledTimes(1)
    } finally { vi.useRealTimers() }
  })

  it('tells how long the thinking took', () => {
    render(<Thinking active={false} duration={75} />)
    expect(screen.getByRole('status').textContent).toBe('Thought for 1 min 15 s')
  })
})

it('has no accessibility problems that axe can find', async () => {
  const sources = [{ title: 'Proof', url: 'https://example.com', quote: 'It is so.' }]
  const { container } = render(
    <main>
      <h1>Chat</h1><h2>Answers</h2>
      <Thinking active><p>Details</p></Thinking>
      <ToolCall title="Read a.ts" status="done" input={{ a: 1 }} output="text" result="8 lines" />
      <ToolCall title="Test" status="failed" error="It failed." />
      <StreamingAnswer sources={sources} text={'# One\n\nText [1]\n\n- [x] a\n- [ ] b\n\n|a|b|\n|-|-|\n|1|2|\n\n```ts\nlet a = 1\n```'} />
      <Sources items={sources} />
      <Approval title="Change a.ts?" allowLabel="Change file" state="open" facts={[{ label: 'File', value: 'a.ts' }]} onAllow={() => {}} onDeny={() => {}}>
        <CodeChanges before={'a\nb'} after={'a\nc'} name="a.ts" />
      </Approval>
      <Approval title="Send?" allowLabel="Send" state="denied" onAllow={() => {}} onDeny={() => {}} />
      <ErrorNotice problem="offline" draft="Hello" onRetry={() => {}} onEditDraft={() => {}} />
      <PromptBox onSend={() => {}} files={{}} />
    </main>,
  )
  // Colours need a real browser, so they are checked there.
  const { violations } = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })
  expect(violations.map(v => `${v.id}: ${v.nodes.map(n => n.html).join(' ')}`)).toEqual([])
})

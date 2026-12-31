import { act, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useFollow, UserMessage } from '../src/index.ts'

/** jsdom has no layout, so the test sets the sizes itself. */
let grew = () => {}
let height = 1000
beforeEach(() => {
  height = 1000
  vi.stubGlobal('ResizeObserver', class { constructor(tell: () => void) { grew = tell } observe() {} disconnect() {} })
})

afterEach(() => { vi.restoreAllMocks() })

function Box() {
  const { box, content, following } = useFollow()
  return <div ref={box} data-testid="box" data-following={following}><div ref={content} /></div>
}

function open() {
  const box = render(<Box />).getByTestId('box')
  Object.defineProperties(box, { scrollHeight: { get: () => height }, clientHeight: { value: 200 } })
  const scroll = (top: number) => { box.scrollTop = top; fireEvent.scroll(box) }
  const resize = (to: number) => { height = to; act(() => grew()) }
  scroll(800)
  return { box, scroll, resize }
}

it('keeps following when buttons disappear and a row appears at the same time', () => {
  const { box, scroll, resize } = open()
  height = 1030
  scroll(780)
  expect(box.dataset.following).toBe('true')
  resize(1100)
  expect(box.scrollTop).toBe(1100)
})

it('keeps following when something disappears and something just as high takes its place', async () => {
  const { box, scroll } = open()
  const buttons = box.firstElementChild!.appendChild(document.createElement('p'))
  await act(async () => buttons.remove())
  scroll(700)
  expect(box.dataset.following).toBe('true')
  expect(box.scrollTop).toBe(1000)
  scroll(700)
  expect(box.dataset.following).toBe('false')
})

it('takes the space key for scrolling, but not on a button', () => {
  const { box, scroll } = open()
  const button = box.firstElementChild!.appendChild(document.createElement('button'))
  fireEvent.keyDown(button, { key: ' ' })
  height = 1030
  scroll(780)
  expect(box.dataset.following).toBe('true')
  fireEvent.keyDown(box, { key: ' ' })
  height = 1060
  scroll(760)
  expect(box.dataset.following).toBe('false')
})

it('stops when someone scrolls up, even while text arrives, and starts again at the end', () => {
  const { box, scroll, resize } = open()
  fireEvent.wheel(box, { deltaY: -100 })
  height = 1020
  scroll(700)
  expect(box.dataset.following).toBe('false')
  resize(1100)
  expect(box.scrollTop).toBe(700)
  scroll(890)
  expect(box.dataset.following).toBe('true')
})

it('stops when someone drags the scrollbar', () => {
  const { box, scroll } = open()
  scroll(500)
  expect(box.dataset.following).toBe('false')
})

describe('with the question at the top', () => {
  /** The question sits 700 below the start of the content, which moves with the scrolling. */
  function ask() {
    let show: 'end' | 'question' = 'question'
    function Talk({ questions }: { questions: number }) {
      const { box, content, following, follow } = useFollow({ show })
      return (
        <div ref={box} data-testid="box" data-following={following}>
          <div ref={content}>{Array.from({ length: questions }, (_, i) => <UserMessage key={i} text={`${i}`} />)}</div>
          <button onClick={follow}>end</button>
        </div>
      )
    }
    const view = render(<Talk questions={1} />)
    const box = view.getByTestId('box'), content = box.firstElementChild as HTMLElement
    const jump = vi.fn(({ top }: { top: number }) => { box.scrollTop = top })
    Object.defineProperties(box, { scrollHeight: { get: () => height }, clientHeight: { value: 200 }, scrollTo: { value: jump } })
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const top = this === box ? 0 : this === content ? -box.scrollTop : this.classList.contains('ai-user') ? 700 - box.scrollTop : 0
      return { top } as DOMRect
    })
    return { view, box, content, jump, more: (next: typeof show) => act(async () => { show = next; view.rerender(<Talk questions={2} />) }) }
  }

  it('makes room, holds the question there while the answer grows, and offers the end when it is out of sight', async () => {
    const { view, box, content, jump, more } = ask()
    await more('question')
    height = 884
    expect(content.style.minHeight).toBe('884px')
    expect(jump).toHaveBeenCalledExactlyOnceWith({ top: 684, behavior: 'smooth' })
    fireEvent.scroll(box)
    expect(box.dataset.following).toBe('true')
    height = 1500
    act(() => grew())
    expect(box.scrollTop).toBe(684)
    expect(box.dataset.following).toBe('false')
    fireEvent.click(view.getByText('end'))
    height = 1600
    act(() => grew())
    expect(box.scrollTop).toBe(1600)
  })

  it('goes back to the end for the next kind of question', async () => {
    const { box, content, jump, more } = ask()
    await more('end')
    expect(jump).not.toHaveBeenCalled()
    expect(content.style.minHeight).toBe('')
    height = 1200
    act(() => grew())
    expect(box.scrollTop).toBe(1200)
  })
})

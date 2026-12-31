import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

/** Closer to the end than this counts as being at the end. */
const NEAR = 32
/** Space above a question that is held at the top. */
const GAP = 16
const TOUCHES = ['wheel', 'touchmove', 'keydown']
const KEYS = ['ArrowUp', 'PageUp', 'Home', 'ArrowDown', 'PageDown', 'End', ' ']
/** Here the space key presses or types something, and nothing scrolls. */
const SPACE_IS_THEIRS = 'button, summary, input, textarea, select'

export interface FollowOptions {
  /**
   * `end` keeps the newest text in view. Good when the AI works in steps and may ask something.
   * `question` puts every new `UserMessage` at the top and lets the answer grow below it. Good for
   * long answers, because the text stands still while someone reads. It can change with every question.
   */
  show?: 'end' | 'question'
}

/**
 * Keeps the right part of a chat in view while text arrives, and leaves it alone once someone scrolls up.
 * Put `box` on the element that scrolls and `content` on the one inside that grows.
 */
export function useFollow({ show = 'end' }: FollowOptions = {}): {
  box: RefObject<HTMLDivElement | null>
  content: RefObject<HTMLDivElement | null>
  /** False when the newest text is out of sight. Show a button that calls `follow` then. */
  following: boolean
  follow: () => void
} {
  const box = useRef<HTMLDivElement>(null), content = useRef<HTMLDivElement>(null)
  const wanted = useRef(true)
  const mode = useRef(show)
  useLayoutEffect(() => { mode.current = show }, [show])
  const [following, setFollowing] = useState(true)

  const follow = useCallback(() => {
    wanted.current = true
    setFollowing(true)
    if (box.current) box.current.scrollTop = box.current.scrollHeight
  }, [])

  useEffect(() => {
    const scroller = box.current, inside = content.current
    if (!scroller || !inside) return
    let last = scroller.scrollTop, height = scroller.scrollHeight, view = scroller.clientHeight, touched = -Infinity, removed = -Infinity
    const questions = inside.getElementsByClassName('ai-user')
    let question = questions[questions.length - 1]
    /** The question is held at the top, and nobody has scrolled since. */
    let held = false, still = false

    const atEnd = () => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < NEAR
    const tell = () => setFollowing(wanted.current || (held && atEnd()))
    const recent = (time = touched) => performance.now() - time < 500
    const touch = (event: Event) => {
      if (event instanceof KeyboardEvent) {
        if (!KEYS.includes(event.key)) return
        if (event.key === ' ' && (event.target as Element).closest(SPACE_IS_THEIRS)) return
      }
      touched = performance.now()
    }

    /** Makes room below the question, so that it can stand at the top while the answer is short. */
    const hold = (behavior: ScrollBehavior) => {
      const start = inside.getBoundingClientRect().top
      const from = question!.getBoundingClientRect().top - start - GAP
      const style = getComputedStyle(inside)
      const padding = style.boxSizing === 'border-box' ? 0 : parseFloat(style.paddingTop) + parseFloat(style.paddingBottom) || 0
      inside.style.minHeight = `${Math.max(0, from + scroller.clientHeight - padding)}px`
      if (still) scroller.scrollTo({ top: start - scroller.getBoundingClientRect().top + scroller.scrollTop + from, behavior })
    }

    const scrolled = () => {
      const up = scroller.scrollTop < last, shorter = recent(removed)
      removed = -Infinity
      if (held && recent()) still = false
      // A question at the top is also "at the end" while its answer is short. Only scrolling down there means "follow".
      if (atEnd() && (!held || (recent() && !up))) wanted.current = true
      // The box also moves up when something in it gets shorter. Only a person counts.
      else if (up && (recent() || (scroller.scrollHeight === height && !shorter))) wanted.current = false
      // Something just as high took the place of what is gone. The size is the same, so `resized` will not go to the end.
      else if (up && shorter && wanted.current) scroller.scrollTop = scroller.scrollHeight
      last = scroller.scrollTop
      height = scroller.scrollHeight
      tell()
    }
    const resized = new ResizeObserver(() => {
      if (held && scroller.clientHeight !== view) hold('instant')
      view = scroller.clientHeight
      if (wanted.current) scroller.scrollTop = scroller.scrollHeight
      tell()
    })
    // A new question may fit into the free room, so its arrival can't be seen from the size.
    const changed = new MutationObserver(changes => {
      if (changes.some(change => change.removedNodes.length > 0)) removed = performance.now()
      const newest = questions[questions.length - 1]
      if (newest === question) return
      question = newest
      held = still = mode.current === 'question' && newest !== undefined
      if (held) {
        wanted.current = false
        hold(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth')
      } else inside.style.minHeight = ''
      tell()
    })
    resized.observe(inside)
    resized.observe(scroller)
    changed.observe(inside, { childList: true, subtree: true })
    scroller.addEventListener('scroll', scrolled, { passive: true })
    for (const name of TOUCHES) scroller.addEventListener(name, touch, { passive: true })
    return () => {
      resized.disconnect()
      changed.disconnect()
      inside.style.minHeight = ''
      scroller.removeEventListener('scroll', scrolled)
      for (const name of TOUCHES) scroller.removeEventListener(name, touch)
    }
  }, [])

  return { box, content, following, follow }
}

import { readdirSync, readFileSync } from 'node:fs'
import { render } from '@testing-library/react'
import ReactMarkdown from 'react-markdown'
import gfm from 'remark-gfm'
import { beforeAll, describe, expect, test } from 'vitest'
import { parts } from '../demo/parts.tsx'
import { loadEngine, StreamingAnswer } from '../src/index.ts'
import { outline } from './outline.ts'

/** Answers from real AI services, in the pieces in which they came. `bench/record.ts` made them. */
interface Recording { question: string; format: 'markdown' | 'jsx'; model: string; end: string; pieces: string[] }
const recordings = readdirSync('test/answers').map(file => ({ name: file.replace('.json', ''), ...JSON.parse(readFileSync(`test/answers/${file}`, 'utf8')) as Recording }))

const plain = { pre: 'pre', code: 'code' }
const answer = (root: Element) => root.querySelector('.ai-answer')!
beforeAll(() => loadEngine())

describe.each(recordings)('$name from $model', ({ name, format, pieces }) => {
  const text = pieces.join('')
  const components = { ...parts, ...plain }

  test('looks the same whether it streams or comes at once', () => {
    const streamed = render(<StreamingAnswer text="" streaming format={format} components={components} />)
    let sofar = ''
    for (const piece of pieces) {
      sofar += piece
      streamed.rerender(<StreamingAnswer text={sofar} streaming format={format} components={components} />)
      expect(streamed.container.getElementsByClassName('ai-plain').length + streamed.container.getElementsByClassName('ai-missing').length).toBe(0)
    }
    streamed.rerender(<StreamingAnswer text={text} format={format} components={components} />)
    const whole = render(<StreamingAnswer text={text} format={format} components={components} />)
    expect(outline(answer(streamed.container))).toBe(outline(answer(whole.container)))
  }, 30_000)

  // `everything` was asked for rare formatting on purpose. README.md says what is missing.
  test.runIf(format === 'markdown' && !/<[A-Z]/.test(text) && name !== 'everything')('has the structure that react-markdown gives it', () => {
    const ours = render(<StreamingAnswer text={text} topHeading={1} components={components} />)
    const theirs = render(<ReactMarkdown remarkPlugins={[gfm]}>{text}</ReactMarkdown>)
    expect(outline(answer(ours.container))).toBe(outline(theirs.container))
  })
})

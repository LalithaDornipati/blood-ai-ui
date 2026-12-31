import { render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { type Components, JsxStream, loadEngine, Markdown, MarkdownStream, StreamingAnswer } from '../src/index.ts'
import { readData, readEntities, readEscapes } from '../src/engine/jsx.ts'

beforeAll(() => loadEngine())

const Chart = ({ data, title }: { data: number[]; title?: string }) => <figure data-sum={data.reduce((a, b) => a + b)}>{title}</figure>
const Card = ({ title, children }: { title?: string; children?: ReactNode }) => <section aria-label={title}>{children}</section>
const components: Components = { Chart, Card }
const html = (text: string, props: { format?: 'jsx'; streaming?: boolean; components?: Components } = {}) => {
  const { container, unmount } = render(<StreamingAnswer text={text} components={components} {...props} />)
  const answer = container.querySelector('.ai-answer')!
  answer.querySelector(':scope > [role=status]')!.remove()
  const result = answer.innerHTML
  // React must find its own elements when it cleans up.
  container.replaceChildren()
  try { unmount() } catch { /* The status is gone already. */ }
  return result
}

describe('components in Markdown', () => {
  it('draws them with their props', () => {
    expect(html('**Sales**\n\n<Chart data={[1, 2]} title="A &amp; B" />\n\nDone.')).toBe(
      '<p><strong>Sales</strong></p><figure data-sum="3">A &amp; B</figure><p>Done.</p>')
  })
  it('reads Markdown inside them', () => {
    expect(html('<Card title="x">\n\n- **a**\n\n</Card>')).toBe('<section aria-label="x"><ul class=""><li><p><strong>a</strong></p></li></ul></section>')
  })
  it('reads signs that are written as names, but not in code', () => {
    expect(html('10&nbsp;km &rarr; &#169; &nix; R&D `&lt;` [a](https://a.b/?x=1&amp;y=2)')).toBe(
      '<p>10&nbsp;km → © &amp;nix; R&amp;D <code>&amp;lt;</code> <a href="https://a.b/?x=1&amp;y=2" target="_blank" rel="noopener noreferrer nofollow">a</a></p>')
  })
  it('never puts a link into a link', () => {
    const at = (text: string) => { const box = document.createElement('div'); box.innerHTML = html(text); return box }
    const box = at('[![Logo](https://a.b/c.png) and **more**](https://a.b)')
    expect(box.querySelectorAll('a')).toHaveLength(1)
    expect(box.textContent).toBe('Logo and more')
  })
  it('leaves other tags as text', () => {
    expect(html('<script>alert(1)</script> <Other>')).toBe('<p>&lt;script&gt;alert(1)&lt;/script&gt; &lt;Other&gt;</p>')
  })
  it('shows nothing of a tag that is still arriving', () => {
    const text = 'Look:\n\n<Chart data={[1, 2]} title="Sales" />'
    for (let i = 8; i < text.length; i++) expect(html(text.slice(0, i), { streaming: true })).toBe('<p>Look:</p>')
    expect(html(text, { streaming: true })).toContain('<figure')
  })
  it('keeps the page alive when a component does not like its props', () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { rerender } = render(<StreamingAnswer text={'Before\n\n<Chart data={7} />\n\nAfter'} components={components} />)
    expect(screen.getByText('“Chart” can’t be shown here.')).toBeTruthy()
    expect(screen.getByText('After')).toBeTruthy()
    rerender(<StreamingAnswer text={'Before\n\n<Chart data={[7]} />\n\nAfter'} components={components} />)
    expect(screen.queryByText(/can’t be shown/)).toBeNull()
    quiet.mockRestore()
  })
  it('never passes on code or props with a special meaning', () => {
    const seen = vi.fn((_: object) => null)
    const text = '<Spy onClick={() => alert(1)} onLoad="x" dangerouslySetInnerHTML={{ __html: "x" }} ref="r" key="k" a={alert(1)} b={`${1}`} c={{ d: -1.5, "e": [null, true,] }} f />'
    render(<StreamingAnswer text={text} components={{ Spy: seen }} />)
    expect(seen.mock.calls[0]![0]).toEqual({ c: { d: -1.5, e: [null, true] }, f: true })
  })
})

describe('answers in JSX', () => {
  const jsx = (text: string, streaming = false) => html(text, { format: 'jsx', streaming })
  it('reads Markdown when the AI wrote that instead', () => {
    expect(jsx('**Tea**\n\n- a\n\n<Chart data={[1]} />')).toBe('<p><strong>Tea</strong></p><ul class=""><li><p>a</p></li></ul><figure data-sum="1"></figure>')
    expect(jsx('Here it is: **', true)).toBe('<p>Here it is: </p>')
    // From the first tag on, it is JSX.
    expect(jsx('Here it is: <p>2 ** 3</p>')).toContain('<p>2 ** 3</p>')
  })
  it('draws the usual tags', () => {
    expect(jsx(`<>
      <h2>Sales</h2>
      <p>Up by <strong>12&nbsp;%</strong>, see <a href="https://a.b/?x=1&amp;y=2">the list</a>.</p>
      <ol start={2}><li>One</li><li done>Two</li></ol>
      <Chart data={[1, 2]} />
    </>`)).toBe(
      '<h4 class="ai-h2">Sales</h4><p>Up by <strong>12&nbsp;%</strong>, see '
      + '<a href="https://a.b/?x=1&amp;y=2" target="_blank" rel="noopener noreferrer nofollow">the list</a>.</p>'
      + '<ol start="2" class=""><li>One</li><li class="ai-task ai-done"><span class="ai-hidden">Done: </span>Two</li></ol>'
      + '<figure data-sum="3"></figure>')
  })
  it('makes a table with and without a head', () => {
    expect(jsx('<table><thead><tr><th>a</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>'))
      .toContain('<table><thead><tr><th scope="col">a</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>')
    expect(jsx('<table><tr><td>1</td></tr></table>')).toContain('<table><tbody><tr><td>1</td></tr></tbody></table>')
  })
  it('keeps code as it was written', () => {
    const [block] = new JsxStream().push('<CodeBlock language="ts">{`\nconst a = \\`\\${b}\\`\nif (a < 1) { /\\d/ }\n`}</CodeBlock>', true)
    expect(block!.node).toEqual({ type: 'codeBlock', language: 'ts', closed: true, code: 'const a = `${b}`\nif (a < 1) { /\\d/ }' })
  })
  it('does not open unsafe links', () => {
    expect(jsx('<a href="javascript:alert(1)">x</a><a href={"java\\nscript:alert(1)"}>y</a>')).toBe('<p><span>x</span><span>y</span></p>')
  })
  it('looks right at every moment', () => {
    const text = '<p>Hi <strong>you</strong> &amp; me</p><ul><li>a <code>b</code></li></ul><CodeBlock>{`x`}</CodeBlock>'
    for (let i = 0; i <= text.length; i++) {
      const { container, unmount } = render(<StreamingAnswer format="jsx" text={text.slice(0, i)} streaming />)
      expect(container.querySelector('.ai-answer')!.textContent, text.slice(0, i)).not.toMatch(/[<>{}`/]|&a/)
      unmount()
    }
  })
})

/** The same numbers on every run, so that a failure can be repeated. */
function random(seed: number) {
  return (below: number) => {
    seed = (seed + 0x6d2b79f5) | 0
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x
    return ((x ^ (x >>> 14)) >>> 0) % below
  }
}

const TAGS = [
  'word', 'ü', '👍🏽', ' ', '\n', '\n\n', '<p>', '</p>', '<b>', '</b>', '<ul>', '</ul>', '<li>', '</li>', '<table>', '<tr>', '<td>', '<th>', '</table>',
  '<Card title="ä">', '</Card>', '<Chart data={[1]} />', '<Chart data={', '}', '{`', '`}', '{"x"}', '<code>', '</code>', '<pre>', '</pre>', '&amp;', '&', '<', '[1]',
  '**', '`', '```\n', '- ', '| a |', '\n|--|\n', '<a href="https://a.b">', '</a>', 'https://a.b/c', '\\',
]

describe('every way to cut a text', () => {
  it.each([['jsx', () => new JsxStream()], ['markdown', () => new MarkdownStream(['Card', 'Chart'])]] as const)('gives the same %s result in 2,000 random texts', (_, make) => {
    for (let seed = 0; seed < 2000; seed++) {
      const pick = random(seed)
      const text = Array.from({ length: 3 + pick(30) }, () => TAGS[pick(TAGS.length)]!).join('')
      const stream = make()
      const kept = new Map<number, string>()
      for (let at = 0; at < text.length;) {
        const size = 1 + pick(7)
        for (const [i, b] of stream.push(text.slice(at, at + size)).entries()) if (b.settled) kept.set(i, kept.get(i) ?? JSON.stringify(b.node))
        at += size
      }
      const last = stream.push('', true).map(b => JSON.stringify(b.node))
      expect(last, JSON.stringify(text)).toEqual(make().push(text, true).map(b => JSON.stringify(b.node)))
      for (const [i, node] of kept) expect(node).toBe(last[i])
    }
  })
})

describe('Markdown', () => {
  it('takes what react-markdown takes', () => {
    const { container } = render(
      <Markdown components={{ a: ({ href, children }) => <a data-own href={href}>{children}</a>, code: ({ className, children }) => <code data-lang={className}>{children}</code>, h1: 'h2' }}>
        {'# T\n\n[x](https://a.b) `c`\n\n```ts\nlet a\n```'}
      </Markdown>)
    expect(container.querySelector('h2')!.textContent).toBe('T')
    expect(container.querySelector('a[data-own]')!.getAttribute('href')).toBe('https://a.b/')
    expect(container.querySelector('pre > code')!.getAttribute('data-lang')).toBe('language-ts')
    expect(container.querySelector('pre > code')!.textContent).toBe('let a\n')
  })
  it('accepts nothing', () => { expect(() => render(<Markdown>{null}</Markdown>)).not.toThrow() })
})

describe('reading values', () => {
  it('reads plain data', () => {
    expect(readData(' [{ name: "a\\n", size: 1_000, "x-y": .5 }, \'b\', `c`, null, undefined, -2e3,] ')).toEqual(
      [{ name: 'a\n', size: 1000, 'x-y': 0.5 }, 'b', 'c', null, undefined, -2000])
  })
  it.each(['a', 'a.b', 'f()', '1 + 1', '[1', '{a}', '{...a}', '`${a}`', 'new Date()', '() => 1', '1 2', '', '[,]', '12px', '['.repeat(100)])('refuses %s', source => {
    expect(() => readData(source)).toThrow()
  })
  it('does not touch how objects work', () => {
    const value = readData('{ "__proto__": { polluted: true }, constructor: 1 }') as Record<string, unknown>
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    expect(value.polluted).toBeUndefined()
  })
  it('stays fast with hostile values', () => {
    const start = performance.now()
    for (const s of ['"'.repeat(20_000), '1'.repeat(20_000) + 'x', '\\'.repeat(20_001), '[1,'.repeat(9000), ' '.repeat(20_000), '`' + '\\\\'.repeat(9000) + '${`']) expect(() => readData(s)).toThrow()
    expect(performance.now() - start).toBeLessThan(1000)
  })
  it('reads entities and escapes', () => {
    expect(readEntities('&lt;&#228;&#xE4;&uuml;&nothing;&#0;&constructor;')).toBe('<ääü&nothing;&#0;&constructor;')
    expect(readEscapes('a\\nb\\\\n\\d\\u00e4\\x41\\u{1F600}')).toBe('a\nb\\n\\däA😀')
  })
})

import { readFileSync } from 'node:fs'
import { render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { type Components, type Formula, loadEngine, StreamingAnswer, type StreamingAnswerProps } from '../src/index.ts'
import { Extras } from '../src/engine/extras.ts'
import { readExpression } from '../src/engine/expression.ts'

beforeAll(() => loadEngine())

const renderMath = ({ tex, block }: Formula) => <var data-block={block || undefined}>{tex}</var>
const Badge = ({ variant, children }: { variant?: string; children?: ReactNode }) => <mark data-variant={variant}>{children}</mark>
const Bar = ({ label, value, status }: { label: string; value: number; status?: string }) => <meter data-status={status} value={value}>{label}</meter>
const components: Components = { Badge, Bar }

function html(text: string, props: Partial<StreamingAnswerProps> = {}): string {
  const { container } = render(<StreamingAnswer text={text} components={components} renderMath={renderMath} expressions {...props} />)
  const answer = container.querySelector('.ai-answer')!.cloneNode(true) as Element
  answer.querySelector(':scope > [role=status]')!.remove()
  return answer.innerHTML
}

describe('formulas', () => {
  it('finds them in a line and on their own', () => {
    expect(html('With $x_i$ and **$w_i * 2 * b$**.')).toBe('<p>With <var>x_i</var> and <strong><var>w_i * 2 * b</var></strong>.</p>')
    expect(html('So:\n\n$$\ny = \\sum_{i=1}^{n} x_i\n$$\n\nDone.')).toBe(
      '<p>So:</p><span class="ai-math"><var data-block="true">y = \\sum_{i=1}^{n} x_i</var></span><p>Done.</p>')
    expect(html('\\[ a \\] and \\( b \\)')).toContain('<var>b</var>')
    expect(html('> $$\n> a\n> = b\n> $$')).toBe('<blockquote><span class="ai-math"><var data-block="true">a\n= b</var></span></blockquote>')
    expect(html('| a |\n|:--|\n| $|x| < 1$ |')).toContain('<td style="text-align: left;"><var>|x| &lt; 1</var></td>')
  })
  it.each([
    'It costs $5 and $6.', 'From $5 to $10, or 5$ to 10$.', 'US$5 or US$6', 'Set $HOME and $PATH.', 'For $6 `$c$`', 'A lone $ and $$', 'Pay \\$5\\$ now',
    '`$x$` and ``$y$``', 'See https://a.b/?q=$x$ now', '$ x $', '$x\n\ny$', '$$\na\n\nb\n$$', '$$$', 'Only \\[ this',
  ])('leaves %j alone', text => { expect(html(text)).toBe(html(text, { renderMath: undefined as never })) })
  it('leaves code alone', () => {
    const text = '```sh\necho $a$ {1 + 1}\n```\n\n- ~~~\n  $a$\n  ~~~\n\nUse `{1 + 1}` and `a\n$b$`.'
    expect(html(text)).toBe(html(text, { renderMath: undefined as never, expressions: false }))
  })
  it('shows the source of a formula that can’t be drawn', () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(html('Look: $a^$.', { renderMath: () => { throw new Error('no') } })).toBe('<p>Look: <code>a^</code>.</p>')
    quiet.mockRestore()
  })
  it('is off without renderMath', () => {
    const { container } = render(<StreamingAnswer text="Is $a$ or {1 + 1}?" />)
    expect(container.querySelector('p')!.textContent).toBe('Is $a$ or {1 + 1}?')
  })
})

describe('calculations', () => {
  const result = (source: string) => {
    const { container } = render(<StreamingAnswer text={`= ${source}`} components={components} expressions />)
    return container.querySelector('p')!.innerHTML.slice(2)
  }
  it.each([
    ['{1 + 2 * 3}', '7'], ['{(7_000_000_000).toLocaleString("en-US")}', '7,000,000,000'], ['{(7_000_000_000 * 2 / 1e9).toFixed(2)}', '14.00'],
    ['{-2 ** 2 + 2 ** 3 ** 2}', '516'], ['{10 - 2 - 3}', '5'], ['{7 % 4}', '3'], ['{.5 + 1.25}', '1.75'],
    ['{2 > 1 ? "yes" : "no"}', 'yes'], ['{1 > 2 || "b" === \'b\' && "both"}', 'both'], ['{null ?? "none"}', 'none'], ['{!true}', ''],
    ['{`${2 + 1} of ${"`"}4`}', '3 of `4'], ['{"a" + 1 + "b"}', 'a1b'], ['{"Hello".toUpperCase().slice(0, 2)}', 'HE'],
    ['{Math.max(1, 5, 3) + Math.round(2.5)}', '8'], ['{[1, 2, 3].reduce((sum, n) => sum + n, 0)}', '6'],
    ['{[3, 4].map((n, i) => n * i).join(" and ")}', '0 and 4'], ['{[{ n: 1 }, { n: 5 }].filter(({ n }) => n > 2).map(({ n: size }) => size)}', '5'],
    ['{Object.entries({ a: 1, b: 2 }).map(([name, n]) => `${name}${n}`).join()}', 'a1,b2'], ['{[1, 2].length}', '2'], ['{{ a: { b: "deep" } }.a.b}', 'deep'],
    ['{{}.__proto__}', ''], ['{1.5e-3 * 2e+3 / /* half */ 2}', '1.5'], ['{1 <= 2 && 2 >= 1 && 1 !== 2 || 3}', ''],
    ['{/* a note */}', ''], ['{[1, /* two */ 2][1]}', '2'], ['{({ a: 1 }).b?.c}', ''], ['{({ a: [4] }).a?.[0]}', '4'], ['{null?.[0]}', ''],
    ['{true && <Badge variant="ok">Fine &amp; <b>good</b></Badge>}', '<mark data-variant="ok">Fine &amp; <strong>good</strong></mark>'],
    ['{<>a{1}<br />{"b"}</>}', 'a1<br>b'], ["{1 > 2 ? <Badge>Don't</Badge> : <Badge>Isn't {1 + 1}</Badge>}", "<mark>Isn't 2</mark>"],
  ])('%s', (source, expected) => { expect(result(source)).toBe(expected) })
  it.each([
    '{name}', '{alert(1)}', '{window.location}', '{"a".constructor}', '{[].constructor("x")}', '{{}.constructor.a}', '{(() => 1)()}', '{[1].map(alert)}',
    '{"key": 1}', '{1, 2}', '{}', '{ }', '{import("x")}', '{new Date()}', '{x = 1}', '{(1).toFixed(999)}', '{1 + "a" * 2}', '{null.a}', '{<script>x</script>}',
    '{<Other />}', '{[1].map(n => { return n })}', '{"a".padStart(1000000000)}', '{this}', '{{ a: 1 }}', '{[1,2].map(function (n) { return n })}', '{function() {}}',
    '{Math.constructor("x")}', '{(5).toLocaleString("no such language!")}', '{"unclosed}',
  ])('leaves %s as text', source => {
    const box = document.createElement('div')
    box.innerHTML = result(source)
    expect(box.textContent).toBe(source)
  })
  it('gives components only plain data', () => {
    const seen = vi.fn((_: object) => null)
    const text = '{[1].map((n, i) => <Spy key={i} n={n + 1} onClick="x" ref="r" dangerouslySetInnerHTML={{ __html: "x" }} style={{ a: 1 }} f={<b>x</b>} on />)}'
    render(<StreamingAnswer text={text} components={{ Spy: seen }} expressions />)
    expect(seen.mock.calls[0]![0]).toEqual({ n: 2, style: { a: 1 }, on: true })
  })
  it('stops when there is too much to do', () => {
    const names = new Set<string>(), ten = '[1,2,3,4,5,6,7,8,9,10]'
    const deep = `{${ten}.map(a => ${ten}.map(b => ${ten}.map(c => ${ten}.map(d => ${ten}.map(e => 1)))))}`
    expect(readExpression(deep, 0, names)).toBe('no')
    expect(readExpression(`{[${'1,'.repeat(40)}].reduce(s => s + s, "aaaaaaaaaa")}`, 0, names)).toBe('no')
    expect(readExpression(`{${'('.repeat(3000)}`, 0, names)).toBe('no')
    expect(readExpression(`{${'[1,'.repeat(2000)}`, 0, names)).toBe('no')
  })
  it('puts a line of its own into a paragraph', () => {
    expect(html('{1 + 1}\n\n{[1, 2].map(n => (\n  <Bar\n    label={`Step ${n}`}\n    value={n}\n  />\n))}')).toBe(
      '<p>2</p><meter value="1">Step 1</meter><meter value="2">Step 2</meter>')
    expect(html('{2 * 3} GB of **{1 + 1}**')).toBe('<p>6 GB of <strong>2</strong></p>')
  })
})

describe('a long lesson with everything in it', () => {
  const lesson = readFileSync('test/lesson.mdx', 'utf8')
  const names = [...new Set([...lesson.matchAll(/<([A-Z]\w+)/g)].map(m => m[1]!))].filter(n => n !== 'Component')
  const Any = (name: string) => ({ children, ...props }: { children?: ReactNode }) => <div data-name={name} data-props={JSON.stringify(props)}>{children}</div>
  const all: Components = Object.fromEntries(names.map(n => [n, Any(n)]))

  it('leaves nothing unread', () => {
    const box = document.createElement('div')
    box.innerHTML = html(lesson, { components: all })
    expect(new Set([...box.querySelectorAll('[data-name]')].map(e => (e as HTMLElement).dataset['name']))).toEqual(new Set(names))
    expect(box.querySelectorAll('var')).toHaveLength(9)
    expect(box.querySelectorAll('[data-name=ProgressBar]')).toHaveLength(5)
    expect(box.textContent).toContain('The model contains 7,000,000,000 parameters.')
    expect(box.textContent).toContain('14.00 GB')
    expect(box.textContent).toContain('Accuracy threshold achieved')
    expect(box.textContent).not.toContain('Additional training required')
    for (const code of box.querySelectorAll('code, pre, var')) code.remove()
    expect(box.textContent).not.toMatch(/[{}$<>]/)
  })

  // The same small generator every time, so that a failure can be repeated.
  const random = (seed: number) => () => ((seed = (seed * 48271) % 2147483647) / 2147483647)
  const known = [...names, 'Badge']

  it('comes to the same wherever it is cut', () => {
    const tricky = [lesson, 'a $x$ b $5 and $6 {1 + 1} `$c$` \\(d\\)\n\n1. ```js\n   {1 + 1} $a$\n   ```\n\n$$\nx\n$$ {[1].map(n => <Badge>{n}</Badge>)} {no} $y\n\nend $',
      '{1.5e-3 /* a */ * 2} {`a${1}$`} {{ a: [1] }.a?.[0]} {1 ** 2 != 3 ? "a\\"}" : \'b\'} {({ a: 1 })["a"]} {[1].map(({ toFixed: n }) => n)} $$x$$ \\\\ \\{ ** `` ` ``']
    const read = (text: string, size: () => number) => {
      const extras = new Extras(known, true, true)
      let out = ''
      for (let at = 0; at < text.length;) {
        const next = Math.min(text.length, at + size())
        out += extras.push(text.slice(at, next), false)
        at = next
      }
      return { out: out + extras.push('', true), pieces: extras.pieces }
    }
    for (const text of tricky) {
      const whole = read(text, () => text.length)
      expect(whole.pieces.length).toBeGreaterThanOrEqual(5)
      expect(read(text, () => 1)).toEqual(whole)
      for (let i = 1; i <= 60; i++) { const next = random(i); expect(read(text, () => 1 + Math.floor(next() * 40))).toEqual(whole) }
    }
  })

  it('never shows half a formula or calculation while it arrives', () => {
    const next = random(7)
    for (let at = 0; at < lesson.length; at += 40 + Math.floor(next() * 80)) {
      const box = document.createElement('div')
      box.innerHTML = html(lesson.slice(0, at), { components: all, streaming: true })
      for (const code of box.querySelectorAll('code, pre, var')) code.remove()
      expect(box.textContent, `after ${at} signs`).not.toMatch(/[{}$<>]/)
    }
  })
})

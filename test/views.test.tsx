import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import axe from 'axe-core'
import { beforeAll, describe, expect, it } from 'vitest'
import { loadEngine, MarkdownStream, readPatch, StreamingAnswer } from '../src/index.ts'
import { scale } from '../src/components/Views.tsx'

beforeAll(loadEngine)

const CITIES = '| City | People | Growth |\n|---|--:|--:|\n| Berlin | 3,700 | 1.5 % |\n| **Hamburg** | 1,900 [1] | −0.5 % |\n| Bremen | 570 | 2 % |\n| Total | 6,170 | 3 % |\n'
const YEARS = '| Year | Visits |\n|---|---|\n| 2024 | 40 |\n| 2021 | 10 |\n| 2020 | 25 |\n'
const STEPS = '1. **Open** the app\n2. Click [Save](https://a.b)\n3. Close it\n   - and wait\n'
const PATCH = '```diff\n--- a/src/export.ts\n+++ b/src/export.ts\n@@ -40,3 +40,3 @@ function x() {\n const a = 1\n-const b = 2\n+const b = 3\n const c = 4\n```\n'

const show = (text: string, props = {}) => render(<StreamingAnswer text={text} smart {...props} />)

describe('views', () => {
  it('reads the numbers of a table', () => {
    const view = new MarkdownStream().push(CITIES, true)[0]!.view
    expect(view).toEqual({
      type: 'chart', labels: 0, rows: 3, moments: undefined,
      series: [{ column: 1, comma: false, values: [3700, 1900, 570] }, { column: 2, comma: false, values: [1.5, -0.5, 2] }],
    })
    const german = new MarkdownStream().push('| Monat | € |\n|-|-|\n| Jan | 1.234,5 |\n| Feb | 12,25 |\n| Mär | 9 |', true)[0]!.view
    expect(german).toMatchObject({ moments: [1, 2, 3], series: [{ comma: true, values: [1234.5, 12.25, 9] }] })
  })

  it('stays out of the way until someone asks for it', () => {
    const { container } = render(<StreamingAnswer text={CITIES + STEPS + PATCH} />)
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(screen.queryByRole('button', { name: /chart|original/ })).toBeNull()
    expect(container.querySelector('.ai-view')).toBeNull()
  })

  it('lets each view be switched off', () => {
    show(CITIES + '\n' + STEPS, { smart: { chart: false } })
    expect(screen.queryByRole('button', { name: 'Show as chart' })).toBeNull()
    expect(screen.getAllByRole('checkbox')).toHaveLength(3)
  })

  it('offers nothing while the table can still grow', () => {
    const { rerender } = show(CITIES, { streaming: true })
    expect(screen.queryByRole('button')).toBeNull()
    rerender(<StreamingAnswer text={CITIES} smart />)
    expect(screen.getByRole('button', { name: 'Show as chart' })).toBeTruthy()
  })
})

describe('views with formulas and calculations', () => {
  const props = { expressions: true, renderMath: ({ tex }: { tex: string }) => <var>{tex}</var> }
  it('names a step with all its words', () => {
    show('1. Work out $x^2$ first\n2. Add **{1 + 2}** to it\n3. Write it down\n', props)
    expect(screen.getAllByRole('checkbox').map(box => box.getAttribute('aria-label'))).toEqual(
      ['1. Work out x^2 first', '2. Add 3 to it', '3. Write it down'])
    expect(document.querySelector('.ai-checklist var')!.textContent).toBe('x^2')
  })
  it('keeps a table that holds one, and offers a chart for the next', () => {
    show('| A | B |\n|---|---|\n| x | {1 + 1} |\n| y | 5 |\n| z | 7 |\n\n' + CITIES, props)
    expect(screen.getAllByRole('table')).toHaveLength(2)
    expect(screen.getAllByRole('button', { name: 'Show as chart' })).toHaveLength(1)
    expect(screen.getByRole('cell', { name: '2' })).toBeTruthy()
  })
})

describe('chart', () => {
  it('shows bars with the numbers as they were written, and the table again', async () => {
    show(CITIES)
    await userEvent.click(screen.getByRole('button', { name: 'Show as chart' }))
    expect(screen.queryByRole('table')).toBeNull()
    const people = screen.getByRole('figure', { name: 'People' }), growth = screen.getByRole('figure', { name: 'Growth' })
    expect(within(people).getAllByRole('listitem').map(li => li.textContent)).toEqual(['Berlin: 3,700', 'Hamburg: 1,900', 'Bremen: 570'])
    const bars = [...growth.querySelectorAll<HTMLElement>('.ai-bar-room > span')].map(b => [b.style.insetInlineStart, b.style.inlineSize])
    expect(bars).toEqual([['20%', '60%'], ['0%', '20%'], ['20%', '80%']])
    expect(screen.getByText('“Total” is only in the table.')).toBeTruthy()
    const button = screen.getByRole('button', { name: 'Show as table' })
    expect(document.activeElement).toBe(button)
    await userEvent.click(button)
    expect(screen.getByRole('table')).toBeTruthy()
  })

  it('draws time from left to right and at its true distance', async () => {
    const { container } = show(YEARS)
    await userEvent.click(screen.getByRole('button', { name: 'Show as chart' }))
    expect(container.querySelector('polyline')!.getAttribute('points')!.split(' ').map(p => p.split(',')[0])).toEqual(['0.0000', '0.2500', '1.0000'])
    const line = screen.getByRole('slider', { name: 'Visits, a line chart' })
    expect(line.getAttribute('aria-valuetext')).toBe('2024: 40')
    fireEvent.keyDown(line, { key: 'ArrowLeft' })
    expect(line.getAttribute('aria-valuetext')).toBe('2021: 10')
    fireEvent.keyDown(line, { key: 'Home' })
    fireEvent.keyDown(line, { key: 'ArrowLeft' })
    expect(line.getAttribute('aria-valuetext')).toBe('2020: 25')
    fireEvent.keyDown(line, { key: 'End' })
    expect(line.getAttribute('aria-valuenow')).toBe('3')
  })

  it('has round numbers at its side', () => {
    expect(scale([10, 40, 25])).toEqual([0, 20, 40])
    expect(scale([97, 99, 98.5])).toEqual([97, 98, 99])
    expect(scale([-5, 12])).toEqual([-10, 0, 10, 20])
    expect(scale([0, 0])).toEqual([0, 0.5, 1])
    expect(scale([0.1, 0.3])).toEqual([0, 0.1, 0.2, 0.3])
    for (const values of [[1e12, 3e12], [-3, -3], [1e-9, 5e-9], [7, 7], [-100, -1]]) {
      const ticks = scale(values)
      expect(ticks.length).toBeGreaterThan(1)
      expect(ticks.length).toBeLessThan(8)
      expect(ticks[0]).toBeLessThanOrEqual(Math.min(...values))
      expect(ticks.at(-1)).toBeGreaterThanOrEqual(Math.max(...values))
    }
  })
})

describe('checklist', () => {
  it('has a box for each step and keeps the text', async () => {
    show(STEPS)
    expect(screen.getByRole('link', { name: 'Save' })).toBeTruthy()
    expect(screen.getByText('0 of 3 done')).toBeTruthy()
    await userEvent.click(screen.getByRole('checkbox', { name: '2. Click Save' }))
    expect(screen.getByText('1 of 3 done')).toBeTruthy()
    expect((screen.getByRole('checkbox', { name: '1. Open the app' }) as HTMLInputElement).checked).toBe(false)
    expect((screen.getByRole('checkbox', { name: '2. Click Save' }) as HTMLInputElement).checked).toBe(true)
  })

  it('begins with what the AI has ticked', () => {
    show('- [x] a\n- [ ] b')
    expect(screen.getAllByRole<HTMLInputElement>('checkbox').map(b => b.checked)).toEqual([true, false])
    expect(screen.getByText('1 of 2 done')).toBeTruthy()
  })

  it('leaves lists alone that your page draws', () => {
    show(STEPS, { components: { li: 'li' } })
    expect(screen.queryByRole('checkbox')).toBeNull()
  })
})

describe('patch', () => {
  it('shows before and after, and the original on request', async () => {
    const { container } = show(PATCH)
    expect(screen.getByText('src/export.ts')).toBeTruthy()
    expect([...container.querySelectorAll('.ai-line')].map(l => l.textContent)).toEqual([
      '40 const a = 1\n', '−Removed: const b = 2\n', '41+Added: const b = 3\n', '42 const c = 4\n',
    ])
    await userEvent.click(screen.getByRole('button', { name: 'Show original text' }))
    expect(container.querySelector('pre')!.textContent).toContain('+++ b/src/export.ts')
    await userEvent.click(screen.getByRole('button', { name: 'Show as changes' }))
    expect(screen.getByText('src/export.ts')).toBeTruthy()
  })

  it('reads several files and parts', () => {
    const git = 'diff --git a/a.ts b/a.ts\nindex 12..34 100644\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-a\n+b\n@@ -9,2 +9,1 @@\n c\n-d\n'
      + 'diff --git a/b.md b/b.md\nnew file mode 100644\n--- /dev/null\n+++ b/b.md\n@@ -0,0 +1 @@\n+--- x\n\\ No newline at end of file\n'
    expect(readPatch(git)).toEqual([
      { name: 'a.ts', before: 'a\n', after: 'b\n', firstLine: 1 },
      { name: 'a.ts', before: 'c\nd\n', after: 'c\n', firstLine: 9 },
      { name: 'b.md', before: '', after: '--- x\n', firstLine: 1 },
    ])
    expect(readPatch('-a\n+b\n c')).toEqual([{ name: '', before: 'a\nc\n', after: 'b\nc\n', firstLine: null }])
    expect(readPatch('-- old comment\n+- new\n')).toEqual([{ name: '', before: '- old comment\n', after: '- new\n', firstLine: null }])
    expect(readPatch(' only\n context')).toEqual([])
  })
})

it('has no accessibility problems', async () => {
  const { container } = show(CITIES + '\n' + YEARS + '\n' + STEPS + '\n' + PATCH)
  for (const button of screen.getAllByRole('button', { name: 'Show as chart' })) await userEvent.click(button)
  const { violations } = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })
  expect(violations.map(v => `${v.id}: ${v.nodes[0]!.html}`)).toEqual([])
})

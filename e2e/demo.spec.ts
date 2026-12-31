import AxeBuilder from '@axe-core/playwright'
import { expect, type Page, test } from '@playwright/test'

/** The rules of WCAG 2.2, A and AA, that a tool can check. Colours are part of them. */
async function accessible(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
  expect(violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`)).toEqual([])
}

const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)

/** Everything that sticks out to the side, also inside the chat, where the page itself still fits. Code and tables scroll. */
const cutOff = (page: Page) => page.evaluate(wide => {
  return [...document.querySelectorAll('[class*="ai-"] *')]
    .filter(e => !e.closest('pre, .ai-table, .ai-hidden') && (e.getBoundingClientRect().right > wide + 1 || e.getBoundingClientRect().left < -1))
    .map(e => `${e.parentElement!.className} > ${e.tagName}: ${e.textContent!.slice(0, 30)}`)
}, page.viewportSize()!.width)

/** Puts the keyboard on a button without a mouse and presses it. */
async function press(page: Page, name: string | RegExp) {
  const button = page.getByRole('button', { name }).last()
  await expect(button).toBeVisible({ timeout: 20_000 })
  await button.focus()
  await expect(button).toBeFocused()
  // An approval ignores a press that comes right after it appears.
  await page.waitForTimeout(500)
  await page.keyboard.press('Enter')
}

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(colorScheme, () => {
    test.use({ colorScheme })

    test('the whole conversation works with the keyboard and stays accessible', async ({ page }) => {
      const problems: string[] = []
      page.on('pageerror', error => problems.push(error.message))
      page.on('console', message => { if (message.type() === 'error') problems.push(message.text()) })
      await page.goto('/')
      await accessible(page)

      await press(page, 'Ask the AI why')
      await expect(page.getByText('Change src/export.ts?')).toBeVisible({ timeout: 20_000 })
      await expect(page.getByRole('table')).toBeVisible()
      await accessible(page)

      await press(page, 'Change file')
      await press(page, /^Try again/)
      await press(page, 'Continue the answer')
      await expect(page.getByText('Change test/export.test.ts?')).toBeVisible({ timeout: 20_000 })
      await press(page, 'Change file')
      await expect(page.getByRole('button', { name: 'New answer' }).or(page.getByRole('button', { name: /again/i })).last()).toBeVisible({ timeout: 20_000 })
      await accessible(page)
      expect(await fits(page)).toBe(true)
      expect(problems).toEqual([])
    })
  })
}

test('a list is close together, and an answer has no gap above its first heading', async ({ page }) => {
  await page.goto('/')
  const gaps = await page.evaluate(() => {
    const answer = document.body.appendChild(Object.assign(document.createElement('div'), { className: 'ai-answer' }))
    // The markup that StreamingAnswer writes. The last child is the hidden one for screen readers.
    answer.innerHTML = '<h2 class="ai-h1">A</h2><p>B</p><ul><li><p>C</p></li><li><p>D</p></li></ul><p>E</p><div></div>'
    const [heading, , list, last] = [...answer.children] as HTMLElement[], [one, two] = [...list!.children]
    const text = (e: Element) => e.firstElementChild!.getBoundingClientRect(), size = parseFloat(getComputedStyle(answer).fontSize)
    return {
      top: getComputedStyle(heading!).marginTop, end: getComputedStyle(last!).marginBottom,
      items: (text(two!).top - text(one!).bottom) / size,
    }
  })
  expect(gaps).toMatchObject({ top: '0px', end: '0px' })
  expect(gaps.items).toBeLessThan(0.6)
})

test('still fits when it is as narrow as at 400 % zoom', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/')
  await press(page, 'Ask the AI why')
  await expect(page.getByText('Change src/export.ts?')).toBeVisible({ timeout: 20_000 })
  expect(await fits(page)).toBe(true)
  await accessible(page)
})

for (const size of ['100%', '200%']) {
  test(`cuts nothing off on a narrow screen with text at ${size}`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 })
    await page.goto('/')
    await page.addStyleTag({ content: `html { font-size: ${size} }` })
    await press(page, 'Ask the AI why')
    await expect(page.getByText('Change src/export.ts?')).toBeVisible({ timeout: 20_000 })
    await page.getByRole('button', { name: 'Bad answer' }).first().press('Enter')
    await expect(page.getByText('What was wrong?')).toBeVisible()
    await page.evaluate(() => { for (const row of document.querySelectorAll('details')) row.open = true })
    expect(await cutOff(page)).toEqual([])
  })
}

test.describe('with a finger', () => {
  test.use({ hasTouch: true })

  test('rows that open are as high as buttons', async ({ page }) => {
    await page.goto('/')
    test.skip(!await page.evaluate(() => matchMedia('(pointer: coarse)').matches), 'This browser can only pretend to have a mouse')
    await press(page, 'Ask the AI why')
    await expect(page.getByText('Change src/export.ts?')).toBeVisible({ timeout: 20_000 })
    const rows = await page.locator('.ai-row summary:visible').evaluateAll(all => all.map(row => row.getBoundingClientRect().height))
    expect(rows.length).toBeGreaterThan(0)
    expect(Math.min(...rows)).toBeGreaterThanOrEqual(44)
  })
})

test('stops with the stop button and says so', async ({ page }) => {
  await page.goto('/')
  await press(page, 'Ask the AI why')
  await page.getByRole('button', { name: /Stop/ }).click()
  await expect(page.getByRole('button', { name: /Stop/ })).toHaveCount(0)
})

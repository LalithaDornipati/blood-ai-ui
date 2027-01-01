import { readFileSync } from 'node:fs'
import { expect, type Page, test } from '@playwright/test'
import { accessible, fits } from './checks.ts'

/** Plays an answer that bench/record.ts kept from the real AI, so nothing leaves this computer. */
async function ask(page: Page, question: RegExp, stream: string, until?: string) {
  const all = readFileSync(new URL(`../test/streams/${stream}`, import.meta.url), 'utf8')
  const contentType = stream.endsWith('.sse') ? 'text/event-stream' : 'application/x-ndjson'
  await page.route('**/api/ask', route => route.fulfill({ contentType, body: until ? all.slice(0, all.indexOf(until)) : all }))
  await page.goto('/live.html')
  await page.getByRole('button', { name: question }).click()
}

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(colorScheme, () => {
    test.use({ colorScheme })

    test('a table becomes a chart and a table again, with the keyboard', async ({ page }) => {
      await ask(page, /best for the café/, 'claude-table.sse')
      await page.getByRole('button', { name: 'Show as chart' }).focus()
      await page.keyboard.press('Enter')
      const revenue = page.getByRole('slider', { name: /Revenue/ })
      await expect(revenue).toHaveAttribute('aria-valuetext', /12,310/)
      await revenue.focus()
      await page.keyboard.press('Home')
      await expect(revenue).toHaveAttribute('aria-valuetext', /8,240/)
      await accessible(page)
      expect(await fits(page)).toBe(true)
      await expect(page.getByRole('button', { name: 'Show as table' })).toHaveCount(1)
      await page.getByRole('button', { name: 'Show as table' }).focus()
      await page.keyboard.press('Enter')
      await expect(page.getByRole('table')).toBeVisible()
    })
  })
}

test('steps can be ticked and a patch shows its text, also on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await ask(page, /SSH key/, 'claude-steps.sse')
  await page.getByRole('checkbox').first().check()
  await expect(page.getByText('1 of 7 done')).toBeVisible()
  await accessible(page)
  expect(await fits(page)).toBe(true)

  await ask(page, /patch that fixes/, 'claude-patch.sse')
  await expect(page.getByText('src/sum.js', { exact: true })).toBeVisible()
  await accessible(page)
  expect(await fits(page)).toBe(true)
  await page.getByRole('button', { name: 'Show original text' }).click()
  await expect(page.getByText('@@ -1,1 +1,1 @@')).toBeVisible()
})

test('a tool waits for a yes, and a failed decision can be made again', async ({ page }) => {
  const decisions: unknown[] = []
  await page.route('**/api/decide', route => { decisions.push(route.request().postDataJSON()); return route.fulfill({ status: decisions.length === 1 ? 500 : 204 }) })
  await ask(page, /Raise the price/, 'claude-asks.sse', 'data: {"type":"tool-approval-response"')
  const box = page.getByRole('region', { name: 'Change the price of “Flat white”?' })
  await expect(box.getByText('€4.20')).toBeVisible()
  await accessible(page)
  // An approval ignores a press that comes right after it appears.
  await page.waitForTimeout(500)
  await box.getByRole('button', { name: 'Change price' }).click()
  await expect(box.getByRole('alert')).toBeVisible()
  await box.getByRole('button', { name: 'Change price' }).click()
  await expect(box.getByText('You allowed this')).toBeVisible()
  expect(decisions).toEqual([{ id: 'approval_1', allowed: true }, { id: 'approval_1', allowed: true }])
})

test('says what to do when the service has a problem', async ({ page }) => {
  await page.route('**/api/ask', route => route.fulfill({ status: 429, headers: { 'retry-after': '30' }, json: { type: 'error', error: { type: 'rate_limit_error', message: 'Slow down' } } }))
  await page.goto('/live.html')
  await page.getByRole('button', { name: /quiz me/ }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.getByText(/in \d+ s/)).toBeVisible()
  await accessible(page)
})

/** Takes the pictures in the README. Start `npm run dev -- --port 5480` first, then `node bench/pictures.ts`. */
import { chromium } from '@playwright/test'

const browser = await chromium.launch({ channel: 'chrome' })
await Promise.all((['light', 'dark'] as const).map(async colorScheme => {
  const page = await browser.newPage({ viewport: { width: 900, height: 1080 }, deviceScaleFactor: 2, colorScheme })
  await page.goto('http://localhost:5480/')
  await page.getByRole('button', { name: 'Ask the AI why' }).click()
  await page.getByText('Change src/export.ts?').waitFor({ timeout: 20_000 })
  await page.waitForTimeout(800)
  await page.screenshot({ path: `docs/demo-${colorScheme}.png` })

  // The recorded answer about the invented café, so that the picture costs nothing.
  const chart = await browser.newPage({ viewport: { width: 900, height: 720 }, deviceScaleFactor: 2, colorScheme })
  await chart.route('**/api/ask', route => route.fulfill({ contentType: 'text/event-stream', path: 'test/streams/claude-table.sse' }))
  await chart.goto('http://localhost:5480/live.html')
  await chart.getByRole('button', { name: /best for the café/ }).click()
  await chart.getByRole('button', { name: 'Show as chart' }).click()
  await chart.mouse.move(0, 0)
  await chart.waitForTimeout(400)
  await chart.screenshot({ path: `docs/chart-${colorScheme}.png` })
}))
await browser.close()

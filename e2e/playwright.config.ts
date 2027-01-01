import { defineConfig, devices } from '@playwright/test'

const ci = !!process.env.CI
const browser = (name: string, device: string, more: object = {}) => ({ name, use: { ...devices[device], ...more } })

export default defineConfig({
  testDir: '.',
  outputDir: '../test-results',
  fullyParallel: true,
  forbidOnly: ci,
  timeout: 60_000,
  reporter: ci ? 'github' : 'list',
  use: { baseURL: 'http://localhost:5481', trace: 'retain-on-failure' },
  webServer: { command: 'npx vite build demo --mode test --outDir ../demo-dist --emptyOutDir && npx vite preview demo --outDir ../demo-dist --port 5481 --strictPort', cwd: '..', url: 'http://localhost:5481', reuseExistingServer: false },
  // On your own computer it uses the Chrome that is there already.
  projects: ci
    ? [browser('chromium', 'Desktop Chrome'), browser('firefox', 'Desktop Firefox'), browser('webkit', 'Desktop Safari'), browser('phone', 'iPhone 15')]
    : [browser('chrome', 'Desktop Chrome', { channel: 'chrome' })],
})

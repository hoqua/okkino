import { defineConfig, devices } from '@playwright/test'
import * as fs from 'node:fs'
import * as path from 'node:path'

/**
 * E2E suite for apps/web. Run from the repo root: `pnpm e2e:web`.
 *
 * Prerequisites (see docs/okkino/step1-how-it-works/HOW-IT-WORKS.md):
 *   pnpm start:db && pnpm db:migrate:dev && pnpm db:seed:dev
 * The config starts `nx serve web` (port 4200) and the stripe-mock container itself
 * when they are not already running, and reuses them when they are.
 */

export const WORKSPACE_ROOT = path.resolve(__dirname, '../..')
export const LOCAL_ENV_FILE = path.join(WORKSPACE_ROOT, '.local.env')

// Load .local.env into this process so helpers (Prisma, webhook signing) see the same values as the app.
// Runs in the runner and in every worker (the config module is evaluated in both).
if (fs.existsSync(LOCAL_ENV_FILE)) {
  for (const line of fs.readFileSync(LOCAL_ENV_FILE, 'utf8').split('\n')) {
    const match = line.match(/^\s*([A-Z_a-z]\w*)\s*=\s*(.*)\s*$/)
    if (match && process.env[match[1]] === undefined) {
      process.env[match[1]] = match[2].replace(/^(["'])(.*)\1$/, '$2')
    }
  }
}

export const BASE_URL = process.env['E2E_BASE_URL'] ?? 'http://localhost:4200'
export const STRIPE_MOCK_URL = `${process.env['STRIPE_API_PROTOCOL'] ?? 'http'}://${
  process.env['STRIPE_API_HOST'] ?? 'localhost'
}:${process.env['STRIPE_API_PORT'] ?? '12111'}`

export default defineConfig({
  testDir: path.join(__dirname, 'src'),
  outputDir: path.join(__dirname, 'test-results'),
  fullyParallel: false,
  workers: 1,
  retries: process.env['CI'] ? 1 : 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  use: {
    baseURL: BASE_URL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'off'
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } }
    }
  ],
  webServer: [
    {
      command: 'sh tools/okkino-env/stripe-mock.sh',
      cwd: WORKSPACE_ROOT,
      // stripe-mock answers 401 (no auth) here, which Playwright treats as "up"; "/" would be a 404.
      url: `${STRIPE_MOCK_URL}/v1/charges`,
      reuseExistingServer: true,
      timeout: 120_000
    },
    {
      command: 'pnpm start:web',
      cwd: WORKSPACE_ROOT,
      url: BASE_URL,
      reuseExistingServer: true,
      timeout: 240_000,
      stdout: 'ignore',
      stderr: 'pipe'
    }
  ]
})

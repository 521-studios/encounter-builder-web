import { chromium } from '@playwright/test'
import { login } from './helpers/login.js'

// Staging Aurora auto-pauses when idle (Devon keeps it on) and takes ~17s to
// resume, so the first lets-roll /api/v1/games after idle stalls past login()'s
// 15s settle wait. One warm sign-in here, with a long wait, resumes the DB before
// any test runs, so the per-test waits stay tight instead of being padded.
export default async function globalSetup(config) {
  const { baseURL } = config.projects[0].use
  const browser = await chromium.launch()
  try {
    await login(await browser.newPage(), baseURL, { settleTimeout: 60_000 })
  } finally {
    await browser.close()
  }
}

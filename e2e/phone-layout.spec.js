import { test, expect } from './helpers/fixtures.js'
import { login, trackApiErrors, openFirstCampaign, createEncounter } from './helpers/login.js'

// m5we: at phone width the open encounter gets the whole screen (no sideways
// scroll, header wraps, sidebar hidden); Close brings the sidebar back.
test('phone width: open encounter fits 390px and hides the sidebar until Close', async ({ page, baseURL }) => {
  const apiErrors = trackApiErrors(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await login(page, baseURL)
  await openFirstCampaign(page)
  await createEncounter(page, `Phone ${Date.now()}`)

  const pageWidth = () => page.evaluate(() => document.documentElement.scrollWidth)
  await expect(page.locator('.sidebar')).toBeHidden()
  for (const tab of await page.getByRole('tab').all()) {
    await tab.click()
    expect(await pageWidth(), `${await tab.innerText()} tab scrolls sideways`).toBeLessThanOrEqual(390)
  }
  await expect(page.getByRole('button', { name: 'Close' }).first()).toBeInViewport()

  await page.getByRole('button', { name: 'Close' }).first().click()
  await expect(page.locator('.sidebar')).toBeVisible()

  expect(apiErrors, 'no API request should return 4xx/5xx').toEqual([])
})

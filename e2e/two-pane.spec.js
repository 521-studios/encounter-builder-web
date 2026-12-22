import { test, expect } from './helpers/fixtures.js'
import { login, trackApiErrors } from './helpers/login.js'

// Selecting a campaign enters the two-pane layout: sidebar (campaign switcher +
// encounter list) | main (encounter, or an empty prompt). The switcher returns
// to the campaign picker.
test('selecting a campaign opens the two-pane shell; the switcher returns to the picker', async ({ page, baseURL }) => {
  const apiErrors = trackApiErrors(page)
  await login(page, baseURL)

  const campaigns = page.locator('button.campaign.module')
  await expect(campaigns.first()).toBeVisible()
  const campaignName = (await campaigns.first().innerText()).trim()
  await campaigns.first().click()

  // Two-pane structure under the title bar (name = switcher, chip = settings):
  // sidebar with the chapter tree, main with the empty prompt.
  await expect(page.locator('.two-pane')).toBeVisible()
  await expect(page.getByTestId('campaign-switcher')).toContainText(campaignName)
  const switcher = page.getByTestId('campaign-switcher')
  await expect(switcher).toBeVisible()
  await expect(page.locator('.sidebar [data-testid="chapter-tree"]')).toBeVisible()
  await expect(page.getByTestId('empty-main')).toBeVisible()

  // 6i52: the title-bar name opens the switcher; its last row returns to the landing.
  await switcher.click()
  await page.getByTestId('switch-all').click()
  await expect(page.locator('.campaigns')).toBeVisible()
  await expect(page.locator('.two-pane')).toHaveCount(0)

  expect(apiErrors, 'no API request should return 4xx/5xx').toEqual([])
})

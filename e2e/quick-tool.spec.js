import { test, expect } from './helpers/fixtures.js'

// fgzf: one click from the landing page to an open encounter on the Encounter tab,
// with party level, party size and creature search showing. Re-entering reopens it.
test('no-sign-in: one click lands in an encounter ready for a monster', async ({ page, baseURL }) => {
  await page.goto(baseURL)
  await page.getByRole('button', { name: 'Use without signing in' }).click()
  await expect(page.getByRole('tab', { name: 'Encounter', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('.editor').getByLabel('party level')).toBeVisible()
  await expect(page.locator('.editor').getByLabel('party size')).toBeVisible()
  await expect(page.locator('[data-testid="creature-search"]').first()).toBeVisible()

  await page.getByRole('button', { name: 'Exit' }).click()
  await page.getByRole('button', { name: 'Use without signing in' }).click()
  await expect(page.locator('.editor')).toBeVisible()
  await expect(page.locator('button.encounter')).toHaveCount(1) // reopened, not a second one
})

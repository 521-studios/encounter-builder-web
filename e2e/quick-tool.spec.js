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
  // ztiq: a one-off shows no dungeon tools until the GM asks for them.
  await expect(page.getByRole('tab', { name: 'Exits' })).toHaveCount(0)
  await page.getByRole('tab', { name: 'Config' }).click()
  await expect(page.locator('.editor').getByLabel('room type')).toHaveCount(0)
  await page.getByTestId('show-room-tools').click()
  await expect(page.getByRole('tab', { name: 'Exits' })).toBeVisible()
  await expect(page.locator('.editor').getByLabel('room type')).toBeVisible()
  await expect(page.locator('.editor').getByLabel('chapter')).toBeFocused() // s4n3

  await page.getByRole('button', { name: 'Exit' }).click()
  await page.getByRole('button', { name: 'Use without signing in' }).click()
  await expect(page.locator('.editor')).toBeVisible()
  await expect(page.locator('button.encounter')).toHaveCount(1) // reopened, not a second one
})

// quck.5.4: a monster and a spell share this game_id, so only the entry id names the creature.
test('a creature that shares its game_id with a spell is still the creature after a reload', async ({ page, baseURL }) => {
  await page.goto(baseURL)
  await page.getByRole('button', { name: 'Use without signing in' }).click()
  await page.locator('[data-testid="creature-search"]').first().fill('Phantasmal Minion')
  await page.locator('[data-testid="search-result"][data-name="Phantasmal Minion"]').first().click()
  await expect(page.getByTestId('monster-header-level')).toHaveText('CREATURE -1')
  await page.reload()
  await expect(page.getByTestId('monster-header-level')).toHaveText('CREATURE -1')
  await page.getByRole('button', { name: /^show stat block for/ }).first().click()
  await expect(page.locator('.monster-view .Monster')).toContainText('Perception')

  // Monster Lab's editor opens it by its entry id too, and so does the changed creature.
  await page.getByRole('button', { name: 'Edit creature' }).click()
  const name = page.getByLabel('Name', { exact: true })
  await expect(name).toHaveValue('Phantasmal Minion')
  await name.fill('Mr Hands')
  await name.blur()
  await expect(page.getByTestId('monster-header')).toContainText('Mr Hands')
  await expect(page.getByText(/can.t be drawn/)).toHaveCount(0)
})

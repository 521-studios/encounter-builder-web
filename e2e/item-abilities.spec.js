import { test, expect } from './helpers/fixtures.js'
import { login, trackApiErrors, openFirstCampaign, createEncounter, addContent } from './helpers/login.js'

// 2jz3: an item a creature carries shows what it lets the creature do, under the
// stat block, so the GM remembers to use it.
test('a carried item shows its activation under the creature', async ({ page, baseURL }) => {
  const apiErrors = trackApiErrors(page)
  await login(page, baseURL)
  await openFirstCampaign(page)
  await createEncounter(page, `Item abilities ${Date.now()}`)

  await addContent(page, 'Monster')
  await page.locator('.monster-search [data-testid="creature-search"]').first().fill('goblin warrior')
  await page.locator('.monster-search [data-testid="search-result"][data-name="Goblin Warrior"]').first().click()
  await expect(page.getByTestId('monster-header')).toBeVisible()
  await expect(page.getByTestId('item-abilities')).toHaveCount(0)

  await page.getByRole('button', { name: /^equipment/ }).click()
  await page.getByRole('button', { name: '+ equipment' }).click()
  await page.locator('.loadout .item-search [data-testid="item-search"]').fill('healing potion')
  await page.locator('.loadout [data-testid="item-search-result"]', { hasText: 'Healing Potion' }).first().click()

  const ability = page.getByTestId('item-ability').first()
  await expect(ability).toContainText('Healing Potion')
  await expect(ability).toContainText('Activate')
  await expect(ability).toContainText('Hit Points') // design: a potion says what it heals
  await expect(page.getByTestId('save-state')).toHaveText('Saved')

  expect(apiErrors, 'no API request should return 4xx/5xx').toEqual([])
})

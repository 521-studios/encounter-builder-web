import { test, expect } from './helpers/fixtures.js'
import { login, trackApiErrors, openFirstCampaign, createEncounter, deleteEncounter, addContent, openTab, openBudget } from './helpers/login.js'

// Slice 4: the encounter's treasure-vs-budget panel — difficulty band from
// monster XP, treasure value from coins/item prices, shown against the Table 5-3
// row with an over/under-target verdict. Driven to a deterministic Extreme band
// (a level-14 dragon at a party override of level 1) so the marking is asserted.
test('encounter budget panel: difficulty band, treasure value, and over/under the Table 5-3 target', async ({ page, baseURL }) => {
  const apiErrors = trackApiErrors(page)
  await login(page, baseURL)
  await openFirstCampaign(page)

  const name = `Budget ${Date.now()}`
  await createEncounter(page, name)

  await openBudget(page)
  const budget = page.getByTestId('treasure-budget')
  // p0rv: no band or Table 5-3 chart until there's something to fight.
  await expect(budget.locator('.treasure-chart')).toHaveCount(0)

  // Pin the effective party to level 1, 4 PCs (deterministic regardless of the
  // campaign default) via the encounter's own override.
  await openTab(page, 'Config')
  await page.locator('.editor').getByLabel('party level').fill('1')
  await page.locator('.editor').getByLabel('party size').fill('4')
  await openTab(page, 'Encounter')

  // A level-14 dragon vs a level-1 party is capped at PL+4 = 160 XP → Extreme.
  await addContent(page, 'Monster')
  const dragon = page.locator('.monster-search [data-testid="search-result"][data-name="Adult Cinder Dragon"]')
  await page.locator('.monster-search [data-testid="creature-search"]').first().fill('adult cinder dragon')
  await expect(dragon).toBeVisible()
  await dragon.click()
  await expect(page.getByTestId('monster-header')).toBeVisible()

  // uku9: the collapsed monster line reads like the book creature stat header —
  // NAME / CREATURE {level} / source / Initiative {stat} {mod}. Level is the
  // creature's own level (14), distinct from the difficulty badge's party level.
  await expect(page.getByTestId('monster-header-level')).toHaveText('CREATURE 14')
  await expect(page.getByTestId('monster-header-init')).toContainText('Initiative Perception')

  // Difficulty resolves to Extreme once the creature entry loads; treasure (0 gp)
  // is under the Extreme target (35 gp at level 1) and the Extreme cell marks ▲.
  await expect(page.getByTestId('encounter-threat')).toHaveText('Extreme')
  await expect(budget.locator('.treasure-chart thead th')).toHaveCount(5) // label + 4 bands
  // Book-style difficulty badge on the title: band + party level ("Extreme 1").
  await expect(page.getByTestId('difficulty-badge')).toContainText('Extreme, party level 1')
  await expect(page.getByTestId('treasure-delta')).toContainText('under the Extreme target')
  const extremeCell = budget.locator('.treasure-chart td[data-band="extreme"]')
  await expect(extremeCell).toHaveAttribute('data-active', 'true')
  await expect(extremeCell).toContainText('▲')

  // Add 40 gp of coin (> the 35 gp Extreme target) → the value flips to over ✓.
  await addContent(page, 'Coin')
  await page.locator('.content-coin').getByLabel('gp', { exact: true }).fill('40')
  await expect(page.getByTestId('treasure-value')).toHaveText('40 gp')
  await expect(page.getByTestId('treasure-delta')).toContainText('over the Extreme target')
  await expect(extremeCell).toContainText('✓')

  // Cleanup.
  await page.getByRole('button', { name: /^Close/ }).click()
  await deleteEncounter(page, name)

  expect(apiErrors, 'no API request should return 4xx/5xx').toEqual([])
})

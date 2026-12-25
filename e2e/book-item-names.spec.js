import { test, expect } from './helpers/fixtures.js'
import { login, trackApiErrors, openFirstCampaign, createEncounter, addContent, openEncounter } from './helpers/login.js'

// n5qd: the names adventures print ("+1 striking pick", "scroll of mending") find a row;
// picking it adds the runes or spell, priced, and it survives a reload.
for (const [query, row, meta] of [
  ['+1 striking pick', '+1 Striking Pick', /Lvl\s4.*100\.7\sgp/],
  ['scroll of mending', 'Scroll of Mending', /Lvl\s1.*4\sgp/],
]) {
  test(`treasure: "${query}" adds the composed item`, async ({ page, baseURL }) => {
    const apiErrors = trackApiErrors(page)
    await login(page, baseURL)
    await openFirstCampaign(page)
    const name = `Book item ${row} ${Date.now()}`
    await createEncounter(page, name)

    await addContent(page, 'Treasure')
    await page.locator('.item-search [data-testid="item-search"]').first().fill(query)
    const result = page.locator(`.item-search [data-testid="item-search-result"][data-name="${row}"]`)
    await expect(result).toContainText(meta)
    await result.click()

    const cardName = page.locator('.treasure-line-wrap .itemcard .Monster__name')
    await expect(cardName).toHaveText(row)
    await expect(page.locator('.variant-hint')).toHaveCount(0)
    await expect(page.getByTestId('save-state')).toHaveText('Saved')

    await page.reload()
    await expect(page.getByTestId('chapter-tree')).toBeVisible()
    await openEncounter(page, name)
    await expect(cardName).toHaveText(row)
    expect(apiErrors, 'no API request should return 4xx/5xx').toEqual([])
  })
}

test('a scroll picked by name can be made a higher rank: its name stays, its price follows', async ({ page, baseURL }) => {
  await login(page, baseURL)
  await openFirstCampaign(page)
  const name = `Heightened scroll ${Date.now()}`
  await createEncounter(page, name)
  await addContent(page, 'Treasure')
  await page.locator('.item-search [data-testid="item-search"]').first().fill('scroll of mending')
  await page.locator('.item-search [data-testid="item-search-result"][data-name="Scroll of Mending"]').click()
  const cardName = page.locator('.treasure-line-wrap .itemcard .Monster__name')
  await expect(cardName).toHaveText('Scroll of Mending')
  await page.getByRole('button', { name: 'change version' }).click()
  await expect(page.locator('.Monster__variant-name').first()).toHaveText('1st-rank Scroll')
  await page.locator('.Monster__variant-name', { hasText: '3rd-rank Scroll' }).click()
  await expect(page.getByText('Treasure: 30 gp')).toBeVisible()
  await expect(page.getByTestId('save-state')).toHaveText('Saved')
  await page.reload()
  await openEncounter(page, name)
  await expect(cardName).toHaveText('Scroll of Mending')
  await expect(page.getByText('Treasure: 30 gp')).toBeVisible()
})

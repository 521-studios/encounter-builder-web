import { test, expect } from './helpers/fixtures.js'
import { login, trackApiErrors, openFirstCampaign, createEncounter, createChapter, addContent, openTab } from './helpers/login.js'

// m5we: at phone width the open encounter gets the whole screen (no sideways
// scroll, header wraps, sidebar hidden); Close brings the sidebar back.
test('phone width: open encounter fits 390px and hides the sidebar until Close', async ({ page, baseURL }) => {
  const apiErrors = trackApiErrors(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await login(page, baseURL)
  await openFirstCampaign(page)
  // pzsb: a select is as wide as its longest option, so long chapter and room names
  // (the Config tab's Chapter select, an exit's target) must not widen the page.
  const ts = Date.now()
  const chapter = `Phone chapter with a long printed name like Lionlodge's ${ts}`
  const target = `Phone exit target with a rather long encounter name ${ts}`
  const name = `Phone ${ts}`
  await createChapter(page, chapter)
  await createEncounter(page, target)
  await page.getByRole('button', { name: 'Close' }).first().click()
  await createEncounter(page, name)

  const pageWidth = () => page.evaluate(() => document.documentElement.scrollWidth)
  await expect(page.locator('.sidebar')).toBeHidden()
  for (const tab of await page.getByRole('tab').all()) {
    await tab.click()
    expect(await pageWidth(), `${await tab.innerText()} tab scrolls sideways`).toBeLessThanOrEqual(390)
  }
  await expect(page.getByRole('button', { name: 'Close' }).first()).toBeInViewport()

  // pzsb: content cards (a creature, a gated pool) fit the column, not the reverse.
  await page.getByRole('tab', { name: 'Encounter' }).click()
  const add = async (label) => {
    await page.getByTestId('add-content').click()
    await page.locator('dialog.challenge-dialog').getByRole('button', { name: label, exact: true }).click()
  }
  await add('Monster')
  await page.locator('.monster-search [data-testid="creature-search"]').last().fill('goblin warrior')
  await page.locator('.monster-search [data-testid="search-result"][data-name="Goblin Warrior"]').first().click()
  await expect(page.getByTestId('monster-header')).toBeVisible()
  await add('Treasure pool')
  // A freeform treasure line and a catalog item whose card is wide (Healing Potion).
  await addContent(page, 'Treasure')
  await page.getByRole('button', { name: '+ custom item' }).click()
  await page.getByTestId('custom-treasure').getByLabel('custom item name').fill('peridot bead')
  await addContent(page, 'Treasure')
  await page.locator('.item-search [data-testid="item-search"]').last().fill('healing potion')
  await page.locator('.item-search [data-testid="item-search-result"]', { hasText: 'Healing Potion' }).first().click()
  await expect(page.locator('.treasure-line-wrap .itemcard')).toBeVisible()
  // fppg: a wide table in a note scrolls inside the note. sj9t: a long link breaks.
  await addContent(page, 'Markdown section')
  await page.locator('.description-input').fill(`https://example.com/${'abcdefghij'.repeat(11)}\n\n` + '| Watch | Guards | Patrol route | Alarm signal | Reinforcements |\n| --- | --- | --- | --- | --- |\n| Midnight | 4 | Battlements/stairs | Two bell strokes | 2d4 rounds |')
  await page.locator('.text-block').getByRole('button', { name: 'Done' }).click()
  const table = page.locator('.description-preview .Markdown__table')
  await expect(table).toBeVisible()
  expect(await table.evaluate((t) => t.scrollWidth > t.clientWidth), 'the wide note table does not scroll').toBe(true)
  expect(await pageWidth(), 'content cards scroll sideways').toBeLessThanOrEqual(390)
  await page.setViewportSize({ width: 320, height: 844 }) // as narrow as a line rolled from a table is at 390
  const over = await page.locator('.treasure-controls').evaluateAll((all) => all.map((c) => c.scrollWidth - c.clientWidth))
  expect(over, 'a treasure control sticks out of its card (57t3)').toEqual(over.map(() => 0))
  await page.setViewportSize({ width: 390, height: 844 })

  await openTab(page, 'Config')
  expect(await pageWidth(), 'Config scrolls sideways with a long chapter name').toBeLessThanOrEqual(390)
  await openTab(page, 'Exits')
  await page.getByRole('button', { name: '+ exit' }).click()
  await page.getByTestId('exit').getByLabel('exit target').selectOption({ label: target })
  expect(await pageWidth(), 'Exits scrolls sideways with a long target').toBeLessThanOrEqual(390)
  await expect(page.getByTestId('save-state')).toHaveText('Saved')

  await page.getByRole('button', { name: 'Close' }).first().click()
  await expect(page.locator('.sidebar')).toBeVisible()

  // 00wtq: on a chapter only the tabs stay pinned; its name and Close scroll away.
  await page.setViewportSize({ width: 390, height: 400 })
  await page.locator('.chapter-name', { hasText: chapter }).click()
  const detail = page.getByTestId('chapter-detail')
  await expect(detail).toBeVisible()
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await expect(detail.getByLabel('chapter name')).not.toBeInViewport()
  const [headBottom, tabsTop] = await page.evaluate(() => [document.querySelector('.app-head').getBoundingClientRect().bottom, document.querySelector('.chapter-detail .tabs').getBoundingClientRect().top])
  expect(Math.abs(tabsTop - headBottom), 'the chapter tabs pin under the app head').toBeLessThanOrEqual(1)

  expect(apiErrors, 'no API request should return 4xx/5xx').toEqual([])
})

import { test, expect } from './helpers/fixtures.js'
import { login, trackApiErrors, openFirstModule, createEncounter, deleteEncounter, addContent, openEncounter } from './helpers/login.js'

// 94yz: a creature changes in Monster Lab's editor, in its row. Elite stands for any
// change: it moves the level, so the row's header and the saved block both show it. The
// record comes back after a reload, and undoing everything puts the plain creature back.
test('make a monster Elite in its row: highlights, persists, and reopens after a reload', async ({ page, baseURL }) => {
  const apiErrors = trackApiErrors(page)
  await login(page, baseURL)
  await openFirstModule(page)

  const name = `Tpl ${Date.now()}`
  await createEncounter(page, name)

  await addContent(page, 'Monster')
  await page.locator('.monster-search [data-testid="creature-search"]').first().fill('goblin warrior')
  await page.locator('.monster-search [data-testid="search-result"]').first().click()
  const show = page.getByRole('button', { name: /^show stat block for/ }).first()
  await show.click()
  const edit = page.getByRole('button', { name: 'Edit creature' })
  await edit.click()
  const lab = page.locator('.monster-view .lab')
  await expect(lab.locator('.Monster')).toBeVisible()
  await expect(lab.locator('.Monster__changed')).toHaveCount(0) // nothing changed yet

  const level = page.getByTestId('monster-header-level').first()
  const before = await level.textContent()
  // The list of changes is beside the block only where there's room.
  const fold = lab.locator('.fold')
  if (await fold.isVisible()) await fold.click()
  const elite = lab.getByRole('button', { name: 'Elite', exact: true })
  const put = page.waitForResponse((r) => r.request().method() === 'PUT' && /lab_record/.test(r.request().postData() || ''))
  await elite.click()
  await expect(elite).toHaveAttribute('aria-pressed', 'true')
  await expect(lab.locator('.Monster__changed').first()).toBeVisible()
  await expect(level).not.toHaveText(before)
  await expect(page.locator('.monster-header-name').first()).toContainText('Elite Goblin Warrior')
  const after = await level.textContent()
  expect((await put).ok()).toBe(true)
  await expect(page.getByTestId('save-state')).toHaveText('Saved')
  await lab.getByRole('button', { name: 'Done' }).click()
  await expect(edit).toBeFocused()

  await page.reload()
  await expect(page.getByTestId('chapter-tree')).toBeVisible()
  await openEncounter(page, name)
  await expect(level).toHaveText(after)
  await show.click()
  await edit.click()
  await expect(lab.locator('.Monster')).toBeVisible()
  if (await fold.isVisible()) await fold.click()
  await expect(elite).toHaveAttribute('aria-pressed', 'true')
  await elite.click()
  await expect(level).toHaveText(before)
  await expect(page.getByTestId('save-state')).toHaveText('Saved')

  await page.getByRole('button', { name: /^Close/ }).click()
  await deleteEncounter(page, name)

  expect(apiErrors, 'no API request should return 4xx/5xx').toEqual([])
})

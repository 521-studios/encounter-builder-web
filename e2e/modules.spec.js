import { test, expect } from './helpers/fixtures.js'
import { login, trackApiErrors, createEncounter, openTab } from './helpers/login.js'

// oxgu.2: a signed-in user can write a module with no lets-roll game at all. A
// module is authored content, so its editor has no play state (status, kills).
// The fixture deletes the module and its encounter afterwards. "Run this module"
// isn't driven here: the API has no run delete yet, so each run would stay behind.
test('create a module and author an encounter in it, no lets-roll game needed', async ({ page, baseURL }) => {
  const apiErrors = trackApiErrors(page)
  await login(page, baseURL)

  const name = `Module ${Date.now()}`
  await page.getByRole('button', { name: 'Create module' }).click()

  // b5vd: it opens on its settings page with the name selected, ready to type over.
  await expect(page.getByLabel('module name')).toBeFocused()
  await page.keyboard.type(name)
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('campaign-switcher')).toContainText(name)
  await expect(page.getByTestId('campaign-kind')).toHaveText('Module')
  await expect(page).toHaveURL(/[?&]module=/)

  await createEncounter(page, `In ${name}`)
  await openTab(page, 'Config')
  await expect(page.getByTestId('encounter-status')).toHaveCount(0)

  // Its settings page has no Let's Roll link: that belongs to a run.
  await page.getByTestId('campaign-settings').click()
  await expect(page.getByTestId('campaign-detail')).toBeVisible()
  await expect(page.getByTestId('run-link')).toHaveCount(0)

  expect(apiErrors).toEqual([])
})

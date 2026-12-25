import { test, expect } from './helpers/fixtures.js'
import { login, openFirstCampaign, createEncounter, openTab, openEncounter } from './helpers/login.js'

// byy2: closing the tab right after typing asks first, and staying keeps the edit.
test('closing the tab with an unsaved edit asks; staying saves it', async ({ page, baseURL }) => {
  await login(page, baseURL)
  await openFirstCampaign(page)
  const name = `Unsaved tab ${Date.now()}`
  await createEncounter(page, name)
  await openTab(page, 'Config')

  const asked = page.waitForEvent('dialog')
  await page.getByLabel('Notes').fill('typed just before closing')
  await page.close({ runBeforeUnload: true })
  const dialog = await asked
  expect(dialog.type()).toBe('beforeunload')
  await dialog.dismiss()

  await expect(page.getByTestId('save-state')).toHaveText('Saved')
  await page.reload() // nothing unsaved now, so no question
  await openEncounter(page, name, 'Config')
  await expect(page.getByLabel('Notes')).toHaveValue('typed just before closing')
})

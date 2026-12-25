import { expect } from '@playwright/test'

// Staging test GM credentials: env only (EB_EMAIL / EB_PASSWORD), never in source.
export function creds() {
  const email = process.env.EB_EMAIL
  const password = process.env.EB_PASSWORD
  if (!email || !password) throw new Error('set EB_EMAIL and EB_PASSWORD (staging GM login) to run e2e')
  return { email, password }
}

// Drive the full OIDC Authorization-Code+PKCE login: SPA "Sign in" → the
// provider's form (auth-service #email/#password, or lets-roll Devise #user_*
// where an env still signs in there) → back to the SPA authed, campaigns loaded.
export async function login(page, baseURL, { settleTimeout = 15_000 } = {}) {
  await page.goto(baseURL, { waitUntil: 'domcontentloaded' })

  const signIn = page.getByRole('button', { name: /sign in/i })
  await signIn.waitFor({ timeout: 15_000 }) // wait for React to render the button
  await signIn.click()

  const { email, password } = creds()
  const emailField = page.locator('#email, #user_email')
  await emailField.waitFor({ timeout: 20_000 })
  await emailField.fill(email)
  await page.locator('#password, #user_password').fill(password)
  await page.locator('input[type="submit"], button[type="submit"]').first().click()

  await page.waitForURL((u) => u.toString().startsWith(baseURL), { timeout: 20_000 })
  // settle into authed: campaigns list (or the "no GM campaigns" empty state)
  await page.locator('.campaigns, .empty').first().waitFor({ timeout: settleTimeout })
  await expect(page.getByRole('button', { name: /sign out/i })).toBeVisible()
}

// Open the test GM's first run (oxgu.2: a run carries play state, so release, kills
// and push work there) and wait for the chapter tree to render.
export async function openFirstCampaign(page) {
  await page.locator('button.campaign.run').first().click()
  await expect(page.getByTestId('chapter-tree')).toBeVisible()
}

// Open the test GM's first module: creatures change in a module, and a run
// only shows them (94yz).
export async function openFirstModule(page) {
  await page.locator('button.campaign.module').first().click()
  await expect(page.getByTestId('chapter-tree')).toBeVisible()
}

// Create-and-open an encounter: click "+ encounter" (Unsorted by default, or the
// per-chapter button inside `group`), name it in the now-open editor, and wait for
// the rename to persist. Leaves the editor open (like a real GM continuing to build).
export async function createEncounter(page, name, group) {
  if (group) await group.getByRole('button', { name: '+ encounter' }).click()
  else await page.getByTestId('new-encounter').click()
  await expect(page.locator('.editor')).toBeVisible()
  // Wait until the editor has actually loaded the new (untitled) encounter before
  // typing — otherwise, when switching from a previously-open editor, the async
  // GET for the new encounter can resolve AFTER the fill and overwrite the name.
  await expect(page.getByLabel('encounter name')).toHaveValue('Untitled encounter')
  // Then wait for the rename PUT itself: the editor shows "Saved" for the clean
  // load, so a bare toHaveText('Saved') could match that before the rename lands.
  const put = page.waitForResponse((r) => r.request().method() === 'PUT' && /\/encounters\/[^/]+$/.test(r.url()))
  await page.getByLabel('encounter name').fill(name)
  await put
  await expect(page.getByTestId('save-state')).toHaveText('Saved')
  // A new (empty) room opens on Config; most specs build content next, so land on Encounter.
  await openTab(page, 'Encounter')
}

// Reveal the room tools (chapter, room type, exits, map) when they're folded away:
// ztiq hides them for a one-off encounter in a module with no chapters.
// The reveal sits on the Config tab, so this leaves Config selected.
export async function showRoomTools(page) {
  await page.getByRole('tab', { name: 'Config', exact: true }).click()
  const reveal = page.getByTestId('show-room-tools')
  if (await reveal.isVisible()) await reveal.click()
}

// Switch the open encounter editor to a tab (Config / Encounter / Exits / Room).
// A room with content opens on Encounter, an empty one on Config (m8z4), so specs pick explicitly.
export async function openTab(page, label) {
  const tab0 = page.getByRole('tab', { name: label, exact: true })
  if (label === 'Config' || !(await tab0.isVisible())) await showRoomTools(page)
  const tab = page.getByRole('tab', { name: label, exact: true })
  await tab.click()
  await expect(tab).toHaveAttribute('aria-selected', 'true')
}

// Create-and-open a chapter, name it, wait for the rename to persist, and close
// back to the tree.
export async function createChapter(page, name) {
  await page.getByTestId('add-chapter').click()
  const detail = page.getByTestId('chapter-detail')
  await expect(detail).toBeVisible()
  const put = page.waitForResponse((r) => r.request().method() === 'PUT' && /\/chapters\/[^/]+$/.test(r.url()))
  await detail.getByLabel('chapter name').fill(name)
  await put
  await expect(detail.getByTestId('chapter-saved')).toHaveText('Saved')
  await detail.getByRole('button', { name: 'Close' }).click()
}

// Add a content row via the Encounter tab's "+ Add" dialog, by its type label
// (Markdown section, Box text, Monster, Hazard, Affliction, Skill check,
// Treasure pool, Treasure, Coin, XP award, Reward).
export async function addContent(page, label) {
  await page.getByTestId('add-content').click()
  const dialog = page.getByRole('dialog', { name: 'Add to the encounter' })
  await dialog.getByRole('button', { name: label, exact: true }).click()
  await expect(dialog).toBeHidden()
}

// Show the encounter's treasure/XP budget table (Encounter tab; the header's
// treasure chip toggles it, and it starts hidden on every open/reload).
export async function openBudget(page) {
  const chip = page.getByTestId('treasure-chip')
  if ((await chip.getAttribute('aria-expanded')) !== 'true') await chip.click()
  await expect(page.getByTestId('treasure-budget')).toBeVisible()
}

// Click a row's × and accept its "Remove this …?" confirm (Playwright dismisses
// dialogs by default, which would cancel the removal).
export async function removeRow(page, row) {
  page.once('dialog', (d) => d.accept())
  await row.getByRole('button', { name: /^Remove / }).click()
}

// Re-open an encounter from the sidebar and land on a tab (default Encounter).
export async function openEncounter(page, name, tab = 'Encounter') {
  await page.locator('button.encounter', { hasText: name }).first().click()
  await expect(page.locator('.editor')).toBeVisible()
  await openTab(page, tab)
}

// Open an encounter from the sidebar and delete it from inside the editor.
export async function deleteEncounter(page, name) {
  await page.locator('button.encounter', { hasText: name }).first().click()
  await expect(page.locator('.editor')).toBeVisible()
  await openTab(page, 'Config') // ilm8: Delete is at the foot of Config
  page.once('dialog', (d) => d.accept())
  await page.getByRole('button', { name: `Delete ${name}` }).click()
  await expect(page.locator('button.encounter', { hasText: name })).toHaveCount(0)
}

// Open a chapter (via its name) and delete it from inside the detail page.
export async function deleteChapter(page, name) {
  await page.getByRole('button', { name: `Open chapter ${name}` }).click()
  const detail = page.getByTestId('chapter-detail')
  await expect(detail).toBeVisible()
  await detail.getByRole('tab', { name: 'Config' }).click() // ilm8: Delete is at the foot of Config
  page.once('dialog', (d) => d.accept())
  await detail.getByRole('button', { name: `Delete chapter ${name}` }).click()
  await expect(page.getByRole('button', { name: `Open chapter ${name}` })).toHaveCount(0)
}

// Fail a test if any app/pfsrd2/lets-roll API call returned 4xx/5xx — this is how
// the game-id-502, OAC-403, and colon-404 bugs would have been caught automatically.
export function trackApiErrors(page) {
  const errors = []
  page.on('response', (r) => {
    const u = r.url()
    const watched = u.includes('/api/app/') || u.includes('/api/v1/') || u.includes('/api/pfsrd2/')
    if (watched && r.status() >= 400) errors.push(`${r.status()} ${r.request().method()} ${u}`)
  })
  return errors
}

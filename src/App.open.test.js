import { test, afterEach, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react'
import { config } from './config.js'
import { resetStore } from './store/store.js'
import { resetPartyTreasure } from './partyTreasure.js'

config.authority = 'https://auth.test'
const { default: App } = await import('./App.jsx')

const realFetch = globalThis.fetch
let sent
beforeEach(() => {
  sent = []
  window.sessionStorage.setItem('eb.silentSignin', '1')
  localStorage.setItem(`oidc.user:${config.authority}:${config.clientId}`, JSON.stringify({ access_token: 't', token_type: 'Bearer', profile: { sub: 'gm' } }))
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true }
  window.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new window.Event('close')) }
})
afterEach(() => {
  cleanup()
  resetStore()
  resetPartyTreasure()
  localStorage.clear()
  window.sessionStorage.clear()
  globalThis.fetch = realFetch
  window.history.replaceState({}, '', '/')
})
function serve(routes) {
  globalThis.fetch = async (url, init = {}) => {
    const op = `${init.method || 'GET'} ${String(url).replace(/^.*\/api\/(app|pfsrd2)/, '')}`
    const body = init.body ? JSON.parse(init.body) : undefined
    if (init.method && init.method !== 'GET') sent.push([op, body])
    const r = routes[op]
    const [status, answer] = r === undefined ? [404, { error: 'nope' }] : typeof r === 'function' ? await r(body) : [200, r]
    return new Response(JSON.stringify(answer), { status, headers: { 'Content-Type': 'application/json' } })
  }
}

const orc = { name: 'ORC Notice', license: 'Open RPG Creative license', sections: [
  { name: 'Attribution', sections: [{ name: 'Monster Core', text: '***Pathfinder Monster Core*** © 2024 Paizo Inc.' }] },
  { name: 'Attributing us', sections: [{ name: 'Pathfinder Open Reference', text: '© 2023 Masterwork Tools LLC.' }] }, { name: 'Core Rulebook', text: '**Core Rulebook** © 2019, Paizo Inc.' }] }
const ogl = { name: 'OPEN GAME LICENSE Version 1.0a', license: 'OPEN GAME LICENSE Version 1.0a', text: 'THE WHOLE OGL', sections: [{ name: 'Bestiary', text: '**Bestiary** © 2019, Paizo Inc.' }] }
const OGL_TEXT = 'The following text is the property of Wizards of the Coast'
const open = { at: '2027-01-02T00:00:00Z', holder: 'Ann Author', publisher: 'Some Press', licence: 'CC-BY-4.0', reserved: ['Old Hob', 'The Mill'], terms: '2026-12-31' }
const mod = { id: 'm1', name: 'The Mill', access: 'owner' }
const routes = (m, more) => ({
  'GET /modules': [m], 'GET /runs': [], 'GET /modules/m1': m, 'GET /examples': [], 'GET /me': { sub: 'gm', admin: true },
  'GET /modules/m1/settings': {}, 'GET /modules/m1/chapters': [],
  'GET /modules/m1/encounters': [{ id: 'e1', name: 'Yard', content: [
    { id: 'a', type: 'monster', monster: { ref: { game_id: 'ghoul' }, count: 1 } }, { id: 'b', type: 'monster', monster: { ref: { game_id: 'rat' }, count: 1 } },
    { id: 'c', type: 'monster', monster: { ref: { game_id: 'gone' }, count: 1 } }, { id: 'd', type: 'treasure', treasure: { ref: { json: { name: 'Mill key', value_cp: 1 } }, qty: 1 } }] }],
  'GET /entries/ghoul/full': { name: 'Ghoul', edition: 'remastered', license: orc, traits: [{ name: 'Medium', edition: 'legacy', text: 'x', sources: [{ name: 'Player Core' }] }] },
  'GET /search?type=sources&limit=1000': { results: [{ entry_id: 'tvr', name: 'Treasure Vault (Remastered)' }, { entry_id: 'tv', name: 'Treasure Vault' }, { entry_id: 'pc', name: 'Player Core' }] }, 'GET /entries/tv/full': { license: { ...ogl, sections: [{ name: 'Treasure Vault', text: '<b>Treasure Vault</b> © 2023' }] } }, 'GET /entries/tvr/full': { license: orc }, 'GET /entries/pc/full': { license: { sections: [{ name: 'Player Core', text: '<div> <b>Player Core (old)</b> © 2019   </div>' }] } }, 'GET /entries/rat/full': { name: 'Giant Rat', edition: 'legacy', license: ogl },
  ...more,
})
const at = async (search, r) => {
  serve(r)
  window.history.replaceState({}, '', search)
  render(<App />)
}

test('r8kxw: the licences page of an open module: its credit, the ORC notice, OGL pieces with the whole text, and what is missing', async () => {
  await at('/?module=m1&view=licences', routes({ ...mod, access: 'read', via: 'open', owner_name: 'Ann Author', open, others_work: [{ name: 'River map', licence: 'CC BY-SA 4.0', credit: '© 2020 Mo Mapper' }, { name: 'GM Core', licence: 'ORC', credit: '© 2023 Paizo Inc.' }] }))
  const page = await screen.findByTestId('licences-page')
  await within(page).findByText('ORC Notice')
  await within(page).findByText(new RegExp(OGL_TEXT))
  const text = page.textContent.replace(/\s+/g, ' ')
  for (const words of [
    'The Mill. © 2027 Ann Author. Published by Some Press.',
    'This product is licensed under the ORC License located at the Library of Congress at TX 9-307-067 and available online at various locations. All warranties are disclaimed as set forth therein.',
    'Pathfinder Monster Core © 2024 Paizo Inc.', 'Pathfinder Open Reference © 2023 Masterwork Tools LLC.', 'GM Core. © 2023 Paizo Inc.If you use our',
    'These entries also contain text from older books, under the OGL:Ghoul: Medium (Player Core), Core RulebookThose books:Core Rulebook © 2019, Paizo Inc.Player Core (old) © 2019',
    'please credit us as follows: The Mill. © 2027 Ann Author. Published by Some Press.',
    'may not be limited to: Old Hob, The Mill, and all elements designated as Reserved Material under the ORC License. The author also offers their own Reserved Material under CC BY 4.0. This doesn’t change the licence of the game rules.',
    'River map (CC BY-SA 4.0). © 2020 Mo Mapper', 'Giant Rat', 'Bestiary © 2019, Paizo Inc.', 'We couldn’t get the licence of: an entry (gone)',
  ]) assert.ok(text.includes(words), words)
  assert.equal(text.split(OGL_TEXT).length, 2)
  assert.ok(!text.includes('copied from'))
})

test('r8kxw: one remastered entry with older text in it is enough to show the OGL, and the Open box names it', async () => {
  const only = { 'GET /modules/m1/encounters': [{ id: 'e1', name: 'Yard', content: [{ id: 'a', type: 'monster', monster: { ref: { game_id: 'ghoul' }, count: 1 } }] }] }
  await at('/?module=m1&view=licences', routes({ ...mod, open }, only))
  const page = await screen.findByTestId('licences-page')
  await within(page).findByText(new RegExp(OGL_TEXT))
  assert.ok(!within(page).getByText('This product is based on the following Licensed Material:').nextSibling.textContent.includes('Core Rulebook'))
  cleanup()
  await at('/?module=m1&view=settings', routes(mod, only))
  fireEvent.click(await screen.findByRole('button', { name: 'Open to everyone…' }))
  assert.equal((await screen.findByTestId('open-legacy')).textContent.trim(), 'Remastered, but with text from older books in it, under the OGL: Ghoul. The licences page says which text. You can still open it.')
})

test("r8kxw: a remastered piece is under the OGL or not by its book's own record", async () => {
  const piece = (name, book) => ({ name, edition: 'remastered', text: 'x', sources: [{ name: book }] })
  await at('/?module=m1&view=licences', routes({ ...mod, open }, {
    'GET /modules/m1/encounters': [{ id: 'e1', name: 'Yard', content: [{ id: 'a', type: 'monster', monster: { ref: { game_id: 'ghoul' }, count: 1 } }] }],
    'GET /entries/ghoul/full': { name: 'Guard', edition: 'remastered', license: { ...orc, sections: orc.sections.slice(0, 2) }, traits: [piece('Bola Shot', 'Treasure Vault'), piece('Net', 'Treasure Vault (Remastered)')] },
  }))
  const page = await screen.findByTestId('licences-page')
  await within(page).findByText(new RegExp(OGL_TEXT))
  assert.match(page.textContent, /under the OGL:Guard: Bola Shot \(Treasure Vault\)Those books:Treasure Vault © 2023/)
  assert.equal(within(page).queryByTestId('licences-missing'), null)
})

test('r8kxw: an older book whose credit line will not load is said to be missing, and Try again gets it', async () => {
  let up = false
  const r = routes({ ...mod, open })
  const list = r['GET /search?type=sources&limit=1000']
  await at('/?module=m1&view=licences', { ...r, 'GET /search?type=sources&limit=1000': () => (up ? [200, list] : [500, {}]), 'GET /entries/gone/full': { name: 'Found', license: orc } })
  assert.match((await screen.findByTestId('licences-missing')).textContent, /the licence of: Player Core\./)
  up = true
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await screen.findByText(/Player Core \(old\) © 2019/)
  assert.equal(screen.queryByTestId('licences-missing'), null)
})

test('r8kxw: a copy names who it was copied from, and claims no licence for its owner', async () => {
  const credit = { module: 'The Mill', holder: 'Ann Author', year: 2027, licence: 'CC-BY-4.0', reserved: ['Old Hob'] }
  await at('/?module=m1&view=settings', routes({ ...mod, name: 'My Mill', credits: [credit] }))
  fireEvent.click(await screen.findByRole('button', { name: 'Licences and credits' }))
  const page = await screen.findByTestId('licences-page')
  await within(page).findByText('ORC Notice')
  assert.match(window.location.search, /view=licences/)
  const text = page.textContent.replace(/\s+/g, ' ')
  assert.equal(text.split('Based on The Mill. © 2027 Ann Author. Story and pictures CC BY 4.0, game rules ORC (or the OGL where listed). This copy may have been changed.').length, 3, 'in the notice and in its own part')
  assert.ok(text.includes('this page claims no licence for them') && text.includes('My Mill, by the owner of this copy.') && text.includes('Old Hob'))
})

test('r8kxw: opening a module: empty names, the exact text to agree to, warnings that do not block', async () => {
  await at('/?module=m1&view=settings', routes(mod, { 'PUT /modules/m1/open': (b) => [200, { ...mod, open: { ...open, ...b }, others_work: b.others_work }] }))
  fireEvent.click(await screen.findByRole('button', { name: 'Open to everyone…' }))
  const box = within(await screen.findByRole('dialog'))
  const go = box.getByRole('button', { name: 'Open to everyone' })
  const holder = box.getByLabelText('Who holds the copyright')
  assert.equal(holder.value, '')
  const [no, yes] = ['No', 'Yes'].map((name) => box.getByRole('radio', { name }))
  assert.ok(!no.checked && !yes.checked, 'whether it’s adapted needs an answer (x7072)')
  fireEvent.click(yes)
  assert.equal(document.getElementById('open-terms').textContent, "The story, characters, places, descriptions, maps and pictures in this module are published under Creative Commons Attribution 4.0 (CC BY 4.0). Anyone may copy them, change them, share them and sell them, as long as they credit me."
    + "The game rules, including creatures and hazards I made or changed, are under the ORC License (or the OGL where listed). Anyone may use those too, and sell what they make with them, under that licence's terms."
    + "I can't take this back. If I close or delete the module, people can keep using what was published, under these licences."
    + "Everything here is mine to publish this way, except the work of others listed on the licences page. That stays under its own licence, and I've checked that the list is complete."
    + "This also covers what's added while the module is open, by me or by anyone I let write in it. I have their agreement.")
  fireEvent.change(holder, { target: { value: ' Ann Author ' } })
  assert.match(box.getByTestId('credit-line').textContent, /© \d{4} Ann Author\.$/)
  fireEvent.change(box.getByLabelText(/^The names that are your own/), { target: { value: 'Old Hob\n\n The Mill ' } })
  assert.match((await box.findByTestId('open-legacy')).textContent, /Giant Rat/)
  assert.match(box.getByTestId('open-unlinked').textContent, /Mill key/)
  assert.ok(go.disabled, 'not agreed yet')
  fireEvent.click(box.getByRole('checkbox'))
  fireEvent.click(box.getByRole('button', { name: 'Add other people’s work' }))
  fireEvent.change(box.getByLabelText('Name'), { target: { value: 'GM Core' } })
  fireEvent.change(box.getByLabelText('Licence'), { target: { value: 'other' } })
  for (const value of ['OGL', 'OGL 1.0a']) {
    fireEvent.change(box.getByLabelText(/^Its terms/), { target: { value } })
    assert.equal(box.getByLabelText(/^Its terms/).value, value, 'the field stays while typing')
  }
  fireEvent.change(box.getByLabelText('Licence'), { target: { value: 'ORC' } })
  fireEvent.change(box.getByLabelText('Credit line'), { target: { value: '© 2023 Paizo Inc.' } })
  assert.match(box.getByTestId('open-unread').textContent, /gone/)
  window.confirm = () => false
  fireEvent.click(box.getByRole('button', { name: 'Close' }))
  assert.ok(screen.getByRole('dialog'), 'what was typed stays')
  assert.ok(go.disabled, 'yes needs a work listed')
  fireEvent.click(no)
  assert.ok(!go.disabled)
  fireEvent.click(go)
  await screen.findByText(/^This module has been open to everyone since/)
  assert.deepEqual(sent.at(-1), ['PUT /modules/m1/open', { holder: 'Ann Author', publisher: '', reserved: ['Old Hob', 'The Mill'], others_work: [{ name: 'GM Core', licence: 'ORC', credit: '© 2023 Paizo Inc.' }], licence: 'CC-BY-4.0', terms: '2026-12-31' }])
})

test('r8kxw: changing the credits keeps the list made by hand; closing asks first', async () => {
  const work = [{ name: 'River map', licence: 'CC BY-SA 4.0', credit: '© 2020 Mo Mapper' }]
  await at('/?module=m1&view=settings', routes({ ...mod, open, others_work: work }, { 'PUT /modules/m1/open': (b) => [200, { ...mod, open, others_work: b.others_work }], 'DELETE /modules/m1/open': mod }))
  fireEvent.click(await screen.findByRole('button', { name: 'Change its credits' }))
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Save' }))
  await waitFor(() => assert.equal(screen.queryByRole('dialog'), null))
  assert.deepEqual(sent.at(-1)[1].others_work, work)
  window.confirm = () => false
  fireEvent.click(screen.getByRole('button', { name: 'Close it to everyone' }))
  assert.equal(sent.length, 1)
  window.confirm = () => true
  fireEvent.click(screen.getByRole('button', { name: 'Close it to everyone' }))
  await screen.findByRole('button', { name: 'Open to everyone…' })
})

test('r8kxw: the licences address of a module that is neither open nor a copy shows its settings', async () => {
  await at('/?module=m1&view=licences', routes(mod))
  await screen.findByTestId('campaign-detail')
  assert.equal(screen.queryByTestId('licences-page'), null)
})

test('r8kxw: an owner who is no admin sees nothing of it', async () => {
  await at('/?module=m1&view=settings', routes(mod, { 'GET /me': { sub: 'gm' } }))
  await screen.findByTestId('campaign-detail')
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(screen.queryByTestId('open-module'), null)
})

test('r8kxw: the landing page waits for slow examples, so nothing moves; a failure or a long wait does not hold it up', async () => {
  const ex = { ...mod, access: 'read', via: 'open', owner_name: 'Ann Author', open }
  const slow = (ms) => () => new Promise((r) => setTimeout(r, ms, [200, [ex]]))
  const r = { ...routes(ex, { 'GET /modules': [] }) }
  await at('/', { ...r, 'GET /examples': slow(200) })
  await new Promise((done) => setTimeout(done, 100))
  assert.equal(screen.queryByText('Your modules'), null)
  await screen.findByTestId('example-modules')
  cleanup()
  await at('/', { ...r, 'GET /examples': () => [500, {}] })
  await screen.findByText('Your modules')
  cleanup()
  await at('/', { ...r, 'GET /examples': slow(3400) })
  const mine = await screen.findByText('Your modules', {}, { timeout: 3300 })
  const late = await screen.findByTestId('example-modules', {}, { timeout: 2000 })
  assert.ok(mine.compareDocumentPosition(late) & 4, 'late ones go below')
})

test('r8kxw: the examples come first for someone with no modules, and are read as an example, not left', async () => {
  const ex = { ...mod, access: 'read', via: 'open', owner_name: 'Ann Author', open }
  await at('/', routes(ex, { 'GET /modules': [], 'GET /examples': [ex] }))
  const list = await screen.findByTestId('example-modules')
  assert.ok(list.compareDocumentPosition(screen.getByText('Your modules')) & 4)
  assert.match(list.textContent, /By Ann Author\./)
  fireEvent.click(within(list).getByRole('button', { name: 'The Mill' }))
  assert.match((await screen.findByTestId('shared-by')).textContent, /^Example by Ann Author/)
  assert.ok(within(await screen.findByTestId('empty-main')).getByRole('button', { name: 'Licences and credits' }))
  fireEvent.click(screen.getByTestId('campaign-settings'))
  await within(await screen.findByTestId('campaign-detail')).findByRole('button', { name: 'Licences and credits' })
  assert.equal(screen.queryByRole('button', { name: 'Leave this module' }), null)
  assert.equal(screen.queryByTestId('open-module'), null)
})

// x7072: modules adapted from someone else's adventure.
import { test, afterEach, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react'
import { config } from './config.js'
import { resetStore } from './store/store.js'
import { resetPartyTreasure } from './partyTreasure.js'
import { noticeOf, paizoNames, storyLicence } from './adapted.js'

config.authority = 'https://auth.test'
const { default: App } = await import('./App.jsx')

const realFetch = globalThis.fetch
const realConfirm = window.confirm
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
  window.confirm = realConfirm
  window.history.replaceState({}, '', '/')
})

const orc = { name: 'ORC Notice', license: 'Open RPG Creative license', sections: [{ name: 'Attribution', sections: [{ name: 'Monster Core', text: '***Pathfinder Monster Core*** © 2024 Paizo Inc.' }] }] }
const ogl = { name: 'OPEN GAME LICENSE Version 1.0a', license: 'OPEN GAME LICENSE Version 1.0a', sections: [{ name: 'Bestiary', text: '**Bestiary** © 2019, Paizo Inc.' }] }
const row = { id: 'w1', title: 'Old Mill', authors: 'Bo Writer', source_url: 'https://example.org/mill', licence: 'CC-BY-SA-3.0', licence_url: 'https://creativecommons.org/licenses/by-sa/3.0/', notice: 'By Bo Writer\nApril 2016', changes: 'New map' }
const open = { at: '2027-01-02T00:00:00Z', holder: 'Ann Author', publisher: 'Some Press', licence: 'CC-BY-SA-4.0', reserved: [], terms: '2027-01-01-by-sa' }
const mod = { id: 'm1', name: 'The Mill', access: 'owner', rev: 'r1' }
const ghoul = { id: 'a', type: 'monster', monster: { ref: { game_id: 'ghoul' }, count: 1 } }
const room = { id: 'e1', name: 'Yard', content: [ghoul] }
function at(search, m, more = {}) {
  const routes = {
    'GET /modules': [m], 'GET /runs': [], 'GET /modules/m1': m, 'GET /examples': [], 'GET /me': { sub: 'gm', admin: true }, 'GET /modules/m1/settings': {}, 'GET /modules/m1/chapters': [],
    'GET /modules/m1/encounters': [room], 'GET /modules/m1/encounters/e1': room, 'GET /entries/ghoul/full': { name: 'Ghoul', edition: 'remastered', license: orc }, 'GET /entries/rat/full': { name: 'Rat', edition: 'legacy', license: ogl }, ...more,
  }
  globalThis.fetch = async (url, init = {}) => {
    const op = `${init.method || 'GET'} ${String(url).replace(/^.*\/api\/(app|pfsrd2)/, '')}`
    const body = init.body ? JSON.parse(init.body) : undefined
    if (init.method && init.method !== 'GET') sent.push([op, body])
    const r = routes[op]
    const [status, answer] = r === undefined ? [404, { error: 'nope' }] : typeof r === 'function' ? await r(body) : [200, r]
    return new Response(JSON.stringify(answer), { status, headers: { 'Content-Type': 'application/json' } })
  }
  window.history.replaceState({}, '', search)
  render(<App />)
}
const plain = (el) => el.textContent.replace(/\s+/g, ' ')
const has = (el, ...words) => words.forEach((w) => assert.ok(plain(el).includes(w), `${w}\nin: ${plain(el)}`))

test('x7072: the licences page of an open adaptation', async () => {
  at('/?module=m1&view=licences', { ...mod, access: 'read', via: 'open', open, adapted_from: [row] })
  const page = await screen.findByTestId('licences-page')
  await within(page).findByText('ORC Notice')
  has(page,
    'Game mechanics are licensed under the ORC License. The art and setting text, adapted from Old Mill by Bo Writer with additions by Ann Author, are Reserved Material under the ORC License and are separately licensed under CC BY-SA 4.0. Paizo material is used under the Community Use Policy and is not covered by either license.',
    'The Mill uses trademarks and/or copyrights owned by Paizo Inc.',
    'The Mill is adapted from Old Mill by Bo Writer (example.org/mill), under CC BY-SA 3.0. New map.By Bo Writer April 2016',
    'The adaptation is © 2027 Ann Author, published by Some Press. The story, characters, places, descriptions, maps and pictures are CC BY-SA 4.0.',
    'These creatures, hazards, items and rules, and not the story, are under the ORC License (or the OGL where listed):',
    'may not be limited to: the story, setting text, maps and pictures, and all elements designated as Reserved Material under the ORC License. The story, setting text, maps and pictures are separately licensed under CC BY-SA 4.0. This doesn’t change the licence of the game rules.')
  assert.ok(!/CC BY 4\.0/.test(plain(page)))
  assert.equal(within(page).getAllByRole('link', { name: 'CC BY-SA 4.0' })[0].getAttribute('href'), 'https://creativecommons.org/licenses/by-sa/4.0/')
})

test('x7072: the short notice with OGL pieces, and with nothing of Paizo’s', async () => {
  const m = { ...mod, open, adapted_from: [row] }
  at('/?module=m1&view=settings', m, { 'GET /modules/m1/encounters': [{ ...room, content: [{ ...ghoul, monster: { ref: { game_id: 'rat' }, count: 1 } }] }] })
  has(await screen.findByTestId('short-notice'), 'ORC License, except those listed below as Open Game Content, which are under the Open Game License 1.0a. The art', 'is not covered by any of these licenses.')
  cleanup()
  resetStore()
  at('/?module=m1&view=settings', m, { 'GET /modules/m1/encounters': [{ ...room, content: [] }] })
  assert.ok(!plain(await screen.findByTestId('short-notice')).includes('Paizo'))
  fireEvent.click(screen.getByRole('button', { name: 'Licences and credits' }))
  await screen.findByText('ORC Notice')
  assert.equal(screen.queryByTestId('paizo-notice'), null)
})

test('x7072: a private adaptation has a page too, with the notice a list left out, and claims no licence', async () => {
  const { notice, ...listed } = row
  let answer
  const slow = new Promise((r) => { answer = r })
  const m = { ...mod, others_work: [{ name: 'River map', licence: 'CC0', credit: 'Mo' }] }
  at('/', { ...m, adapted_from: [listed] }, { 'GET /modules/m1': async () => (await slow, [200, { ...m, adapted_from: [row] }]) })
  fireEvent.click(await screen.findByRole('button', { name: 'The Mill' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Licences and credits' }))
  const page = await screen.findByTestId('licences-page')
  assert.ok(within(page).getByTestId('notices-loading'), 'not shown as complete before they’re here')
  answer()
  await within(page).findByText(/April 2016/)
  assert.equal(within(page).queryByTestId('notices-loading'), null)
  has(page, 'River map (CC0). Mo', 'The Mill is adapted from Old Mill by Bo Writer', 'This page claims no licence for the adaptation.')
  assert.ok(!/ORC|4\.0/.test(plain(page)))
})

test('x7072: ticking the CC BY text doesn’t agree to the BY-SA one, when a source is added over the box', async () => {
  let saved = mod
  at('/?module=m1&view=settings', mod, { 'GET /modules/m1': () => [200, saved], 'PUT /modules/m1/adapted-from': (b) => [200, (saved = { ...saved, adapted_from: b.adapted_from })] })
  fireEvent.click(await screen.findByRole('button', { name: 'Open to everyone…' }))
  const box = within(await screen.findByRole('dialog'))
  fireEvent.click(box.getByRole('checkbox'))
  assert.ok(box.getByRole('checkbox').checked)
  fireEvent.click(box.getByRole('radio', { name: 'Yes' }))
  fireEvent.click(box.getByRole('button', { name: 'Add what it’s adapted from' }))
  const form = within(await screen.findByRole('dialog', { name: /is adapted from$/ }))
  const type = (label, value) => fireEvent.change(form.getByLabelText(label), { target: { value } })
  await form.findByLabelText('Its title')
  for (const [label, value] of [['Its title', 'Old Mill'], [/^Its authors/, 'Bo'], [/^Its licence/, 'CC-BY-SA-4.0'], [/^Its own copyright/, '© Bo'], [/^What you changed/, 'All']]) type(label, value)
  fireEvent.click(form.getByRole('button', { name: 'Add another work' })) // left empty: not sent
  fireEvent.click(form.getByRole('button', { name: 'Save' }))
  await box.findByTestId('open-adapted')
  assert.equal(sent.at(-1)[1].adapted_from.length, 1)
  assert.match(document.getElementById('open-terms').textContent, /ShareAlike/)
  assert.ok(!box.getByRole('checkbox').checked && box.getByRole('button', { name: 'Open to everyone' }).disabled)
})

test('x7072: another licence for a work drops the old one’s address', async () => {
  at('/?module=m1&view=settings', { ...mod, adapted_from: [row] }, { 'PUT /modules/m1/adapted-from': (b) => [200, { ...mod, adapted_from: b.adapted_from }] })
  fireEvent.click(await screen.findByRole('button', { name: 'Change what it’s adapted from' }))
  const form = within(await screen.findByRole('dialog'))
  fireEvent.change(await form.findByLabelText(/^Its licence/), { target: { value: 'CC-BY-4.0' } })
  fireEvent.click(form.getByRole('button', { name: 'Save' }))
  await waitFor(() => assert.equal(sent.length, 1))
  assert.equal(sent[0][1].adapted_from[0].licence_url, '')
})

test('x7072: a copy says what it was copied from, under that licence, and what its owner adds', async () => {
  const credit = { module: 'The Mill', module_id: 'm0', holder: 'Ann Author', year: 2027, licence: 'CC-BY-SA-4.0', reserved: null }
  at('/?module=m1&view=licences', { ...mod, name: 'My Mill', credits: [credit], adapted_from: [{ ...row, locked: true }] })
  const page = await screen.findByTestId('licences-page')
  await within(page).findByText('ORC Notice')
  has(page, 'with additions by Ann Author, are Reserved Material', 'What you add to the story is under CC BY-SA 4.0 too, if you share this copy.', 'Based on The Mill. © 2027 Ann Author. Story and pictures CC BY-SA 4.0, game rules ORC')
})

test('x7072: the owner lists a work; a rename meanwhile is no clash, another list is', async () => {
  let saved = { ...mod }
  at('/?module=m1&view=settings', mod, { 'GET /modules/m1': () => [200, saved], 'GET /me': { sub: 'gm' },
    'PUT /modules/m1/adapted-from': (b) => (b.rev !== saved.rev ? [409, { error: 'changed', current: saved }] : [200, (saved = { ...saved, rev: saved.rev + '+', adapted_from: b.adapted_from })]) })
  const press = async (name) => fireEvent.click(await screen.findByRole('button', { name }))
  await press('Add what it’s adapted from')
  const box = within(await screen.findByRole('dialog'))
  const type = (label, value) => fireEvent.change(box.getByLabelText(label), { target: { value } })
  await box.findByLabelText('Its title')
  type('Its title', 'Old Mill')
  type(/^Its authors/, 'Bo Writer')
  type(/^Its licence/, 'CC-BY-SA-3.0')
  type(/^Its own copyright/, 'By Bo Writer')
  type(/^What you changed/, 'New map')
  saved = { ...saved, name: 'Renamed', rev: 'r2' }
  fireEvent.click(box.getByRole('button', { name: 'Save' }))
  await waitFor(() => assert.equal(screen.queryByRole('dialog'), null))
  assert.deepEqual(sent.map(([, b]) => b.rev), ['r1', 'r2'])
  assert.equal(saved.adapted_from[0].title, 'Old Mill')
  has(screen.getByTestId('adapted-from'), 'is adapted from Old Mill by Bo Writer, under CC BY-SA 3.0. New map.')

  await press('Change what it’s adapted from')
  const again = within(await screen.findByRole('dialog'))
  fireEvent.change(await again.findByLabelText('Its title'), { target: { value: 'Mine' } })
  saved = { ...saved, rev: 'r9', adapted_from: [{ ...row, title: 'Theirs' }] }
  fireEvent.click(again.getByRole('button', { name: 'Save' }))
  assert.match((await again.findByRole('alert')).textContent, /changed somewhere else/)
  assert.equal(saved.adapted_from[0].title, 'Theirs')
  assert.equal(again.getByLabelText('Its title').value, 'Mine', 'what was typed stays')
})

test('x7072: a locked work can’t be edited, and one in an open module keeps its licence and its place', async () => {
  at('/?module=m1&view=settings', { ...mod, open, adapted_from: [{ ...row, locked: true }, { ...row, id: 'w2', title: 'Inn' }] })
  fireEvent.click(await screen.findByRole('button', { name: 'Change what it’s adapted from' }))
  const box = within(await screen.findByRole('dialog'))
  const locked = within(await box.findByRole('group', { name: 'Old Mill' }))
  assert.ok(!locked.queryByRole('textbox') && !locked.queryByRole('button'))
  const mine = within(box.getByRole('group', { name: 'Inn' }))
  assert.ok(mine.getByLabelText(/^Its licence/).disabled && !mine.queryByRole('button', { name: /Remove/ }) && !mine.getByLabelText('Its title').disabled)
})

test('x7072: opening an adaptation: its own text to agree to, its licence, and names of Paizo’s', async () => {
  at('/?module=m1&view=settings', { ...mod, adapted_from: [row] }, { 'PUT /modules/m1/open': (b) => [200, { ...mod, open: { ...open, ...b }, adapted_from: [row] }],
    'GET /modules/m1/settings': { content: [{ id: 't', type: 'markdown', markdown: { body: 'A road to Absalom.' } }] } })
  fireEvent.click(await screen.findByRole('button', { name: 'Open to everyone…' }))
  const box = within(await screen.findByRole('dialog'))
  has(box.getByTestId('open-adapted'), 'Adapted from Old Mill, so the story is published under CC BY-SA 4.0')
  assert.equal(box.queryByRole('radio'), null)
  assert.equal(document.getElementById('open-terms').textContent, [
    'This module is adapted from the work listed under "Adapted from". Its story, characters, places, descriptions, maps and pictures are published under Creative Commons Attribution-ShareAlike 4.0 (CC BY-SA 4.0), as the original\'s licence requires. Anyone may copy them, change them, share them and sell them, as long as they credit the original\'s authors and me, say what they changed, and share their version under the same licence.',
    "The game rules, including creatures and hazards I made or changed, are separate pieces under the ORC License (or the OGL where listed). Anyone may use those too, and sell what they make with them, under that licence's terms. I haven't copied rules text into the story, or the original's text into the rules.",
    "I can't take this back. If I close or delete the module, people can keep using what was published, under these licences.",
    "I read the original's licence on the original itself, and it allows this. What I changed and added is mine to publish this way. Any other work by others is on the licences page, stays under its own licence, and I've checked that the list is complete.",
    "This also covers what's added while the module is open, by me or by anyone I let write in it. I have their agreement."].join(''))
  has(await box.findByTestId('open-paizo'), 'Absalom')
  fireEvent.change(box.getByLabelText('Who holds the copyright'), { target: { value: 'Ann Author' } })
  fireEvent.click(box.getByRole('checkbox'))
  const go = box.getByRole('button', { name: 'Open to everyone' })
  await waitFor(() => assert.ok(!go.disabled))
  fireEvent.click(go)
  await screen.findByText(/^This module has been open to everyone since/)
  assert.deepEqual(sent.at(-1)[1], { holder: 'Ann Author', publisher: '', reserved: [], others_work: [], licence: 'CC-BY-SA-4.0', terms: '2027-01-01-by-sa' })
})

test('x7072: a printed room ends with the credit, from a run too, and says so if it can’t be read', async () => {
  const run = { id: 'r1', module_id: 'm1', name: 'Tuesday' }
  const yard = { ...room, content: [] }
  const runs = { 'GET /modules/m1/encounters': [yard], 'GET /modules/m1/encounters/e1': yard, 'GET /runs': [run], 'GET /runs/r1': run, 'GET /runs/r1/encounters': [yard], 'GET /runs/r1/encounters/e1': yard }
  const print = async (search, m, more) => {
    cleanup()
    resetStore()
    at(search, m, { ...runs, ...more })
    fireEvent.click(await screen.findByRole('button', { name: /print/i }))
    await screen.findByTestId('print-sheet')
    return screen.queryByTestId('print-credit')
  }
  const line = 'The Mill, adapted from Old Mill by Bo Writer (example.org/mill), CC BY-SA 3.0 (creativecommons.org/licenses/by-sa/3.0). Changed.'
  has(await print('/?run=r1&encounter=e1', { ...mod, open, adapted_from: [row] }), line, 'The Mill. © 2027 Ann Author. Published by Some Press. Story and pictures CC BY-SA 4.0 (creativecommons.org/licenses/by-sa/4.0).', '/?module=m1&view=licences')
  // from the list, and from a run just started
  for (const [name, more] of [[/Tuesday/, {}], ['Run The Mill', { 'GET /runs': [], 'POST /runs': [201, run] }]]) {
    cleanup()
    resetStore()
    at('/', { ...mod, adapted_from: [row] }, { ...runs, ...more, ...(more['POST /runs'] && { 'POST /runs': () => [201, run] }) })
    fireEvent.click((await screen.findAllByRole('button', { name }))[0])
    fireEvent.click(await screen.findByText('Yard'))
    fireEvent.click(await screen.findByRole('button', { name: /print/i }))
    has(await screen.findByTestId('print-credit'), line)
  }
  has(await print('/?module=m1&encounter=e1', { ...mod, adapted_from: [row], credits: [{ module: 'First', module_id: 'm0', holder: 'Ann', year: 2027, licence: 'CC-BY-SA-4.0' }] }), line, 'Based on First. © 2027 Ann.', '/?module=m0&view=licences')
  assert.equal(await print('/?module=m1&encounter=e1', mod), null)
  has(await print('/?run=r1&encounter=e1', mod, { 'GET /modules/m1': () => [500, {}] }), 'We couldn’t read this module’s licences and credits.')
})

test('x7072: which licence a story is under, and Paizo’s names', () => {
  const none = { open: null, credits: [], adaptedFrom: [] }
  assert.equal(storyLicence(none), 'CC-BY-4.0')
  assert.equal(storyLicence({ ...none, adaptedFrom: [{ licence: 'CC-BY-4.0' }] }), 'CC-BY-4.0')
  assert.equal(storyLicence({ ...none, credits: [{ licence: 'CC-BY-SA-4.0' }] }), 'CC-BY-SA-4.0')
  assert.equal(noticeOf({ ...none, adaptedFrom: [row] }), null)
  assert.equal(noticeOf({ ...none, credits: [{ holder: 'Ann', licence: 'CC-BY-4.0' }], adaptedFrom: [row] }), null, 'a row the copy’s owner added isn’t published')
  assert.equal(noticeOf({ open: null, credits: [{ holder: 'Ann', licence: 'CC-BY-4.0' }], adaptedFrom: [{ ...row, locked: true }] }), null, 'Ann’s was no BY-SA adaptation')
  assert.deepEqual(paizoNames({ ref: { json: { name: 'Priest of Desna' } } }, { ref: { json: { name: 'Hellknight' }, base: { game_id: 'x' } } }, 'ABSALOM'), ['ABSALOM', 'Desna'])
  assert.deepEqual(paizoNames('Varisian wine', [{ ref: { name: 'Hellknight' }, monster: { nickname: 'Desna’s own' } }], null, 'Taldorous'), ['Desna', 'Varisia'])
})

import { test, afterEach, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { act, render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react'
import { UserManager } from 'oidc-client-ts'
import { config } from './config.js'
import { chKey, modKey, resetStore } from './store/store.js'
import { setAnon } from './api/anon.js'
import { addBothChanged } from './bothChanged.js'

config.authority = 'https://auth.test'
const { default: App } = await import('./App.jsx')

// 65f2k: reading a module someone else wrote. HOSTILE goes in every text field it has.
const HOSTILE = '<img src=x onerror="window.pwned=1"><script>window.pwned=1</script> [click](javascript:window.pwned=1) <a href="javascript:window.pwned=1">x</a>'
const SIGNED_IN = JSON.stringify({ access_token: 't', token_type: 'Bearer', profile: { sub: 'gm' } })
const userKey = `oidc.user:${config.authority}:${config.clientId}`

const realFetch = globalThis.fetch
const realRedirect = UserManager.prototype.signinRedirect
let sent // every /api/app request that isn't a GET
beforeEach(() => {
  sent = []
  window.sessionStorage.setItem('eb.silentSignin', '1')
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true } // jsdom has none
  window.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new window.Event('close')) }
})
afterEach(() => {
  cleanup()
  resetStore()
  localStorage.clear()
  sessionStorage.clear()
  globalThis.fetch = realFetch
  UserManager.prototype.signinRedirect = realRedirect
  window.history.replaceState({}, '', '/')
})
const sessionStorage = window.sessionStorage

// routes: { 'GET /modules': body | (request body) => [status, body] }
function serve(routes) {
  globalThis.fetch = async (url, init = {}) => {
    const path = String(url).replace(/^.*\/api\/app/, '')
    const op = `${init.method || 'GET'} ${path}`
    const body = init.body ? JSON.parse(init.body) : undefined
    if (String(url).startsWith('/api/app') && !op.startsWith('GET')) sent.push([op, body])
    const r = routes[op]
    const [status, answer] = r === undefined ? (/openid-configuration/.test(url) ? [200, { issuer: config.authority }] : [404, { error: 'nope' }]) : typeof r === 'function' ? r(body) : [200, r]
    return new Response(status === 204 ? null : JSON.stringify(answer), { status, headers: { 'Content-Type': 'application/json' } })
  }
}

const shared = { id: 'm1', name: `AV ${HOSTILE}`, access: 'read', owner_name: `Olive ${HOSTILE}`, source: { name: HOSTILE } }
const block = (o, type) => ({ 'game-obj': o, type, name: HOSTILE, sources: [], sections: [{ name: HOSTILE, type: 'section', text: HOSTILE }] })
const monster = { ref: { json: { ...block('Monsters', 'creature'), stat_block: { type: 'stat_block', name: HOSTILE, statistics: { str: 1, dex: 1, con: 1, int: 1, wis: 1, cha: 1 }, defense: { ac: { value: 13 }, hitpoints: [{ hp: 45 }] } } } }, count: 1, nickname: HOSTILE }
const treasure = { line_id: 'l1', ref: { json: { name: HOSTILE, description: HOSTILE } }, qty: 1, masked: true, mask_label: HOSTILE, state: 'hidden', state_note: HOSTILE }
const check = { skill: HOSTILE, dc: 12, description: HOSTILE, options: [{ skill: HOSTILE, dc: 12 }], outcomes: { crit_success: HOSTILE, success: HOSTILE, failure: HOSTILE, crit_failure: HOSTILE } }
const room = {
  id: 'e1', name: `Room ${HOSTILE}`, status: 'prepared', chapter_id: 'c1', notes: HOSTILE, repeats: HOSTILE, monsters: [], treasure: [], currency: {}, source: { name: HOSTILE, page: 3 },
  variants: [{ id: 'v1', name: HOSTILE, kind: 'custom', default: true }, { id: 'v2', name: HOSTILE, kind: 'custom' }],
  exits: [{ label: HOSTILE, skill: HOSTILE, dc: 12 }, { to_encounter_id: 'e2', label: HOSTILE }],
  preconditions: [{ note: HOSTILE }, { after_encounter_id: 'e2', note: HOSTILE }],
  content: [
    { type: 'markdown', markdown: { title: HOSTILE, body: HOSTILE } },
    { type: 'box_text', markdown: { title: HOSTILE, body: HOSTILE } },
    { type: 'monster', monster },
    { type: 'hazard', monster: { ref: { json: { ...block('Hazards', 'hazard'), hazard: { type: 'stat_block_section', subtype: 'hazard', name: HOSTILE, text: HOSTILE } } }, count: 1 } },
    { type: 'affliction', monster: { ref: { json: { ...block('Diseases', 'affliction'), affliction: { type: 'stat_block_section', subtype: 'affliction', name: HOSTILE, affliction_type: 'disease', text: HOSTILE } } }, count: 1 } },
    { type: 'skill_check', skill_check: check },
    { type: 'pool', pool: { name: HOSTILE } },
    { type: 'treasure', treasure },
    { type: 'coin', coin: { gp: 1, state_note: HOSTILE } },
    { type: 'xp_award', xp_award: { xp: 10, reason: HOSTILE } },
    { type: 'reward', reward: { kind: 'information', label: HOSTILE, description: HOSTILE } },
    { type: 'image', image: { key: 'maps/m1/a.png', url: '/maps/m1/a.png', caption: HOSTILE, alt: HOSTILE } },
    { type: 'resolution', resolution: { name: HOSTILE, note: HOSTILE } },
    { type: 'clue', clue: { name: HOSTILE, text: HOSTILE, check } },
    { type: 'table', table: { name: HOSTILE, die: 'd4', rows: [{ min: 1, max: 2, text: HOSTILE, monster }, { min: 3, max: 4, text: HOSTILE, treasure }] } },
    { type: 'subsystem', subsystem: { kind: HOSTILE, name: HOSTILE, text: HOSTILE, obstacles: [{ name: HOSTILE, text: HOSTILE, checks: [{ skill: HOSTILE, dc: 12 }], points: 2 }], thresholds: [{ points: 3, text: HOSTILE }] } },
    { type: 'object', object: { name: HOSTILE, ac: 12, text: HOSTILE } },
  ].map((c, i) => ({ id: `i${i}`, ...c })),
}
const story = room.content.filter((c) => ['markdown', 'box_text', 'image'].includes(c.type)) // qkv8e
const chapter = { id: 'c1', content: story, name: `Chapter ${HOSTILE}`, order: 0, source: { name: HOSTILE, page: 2 }, map_positions: { e1: { x: 0, y: 0 } }, map_image: { key: 'maps/m1/c1/m.png', url: '/maps/m1/c1/m.png', width: 800, height: 600 } }
const module1 = {
  'GET /modules': [shared],
  'GET /runs': [],
  'GET /modules/m1': shared,
  'GET /modules/m1/settings': { party_level: 3, content: story },
  'GET /modules/m1/chapters': [chapter],
  'GET /modules/m1/encounters': [room, { ...room, id: 'e2', content: [] }],
  'GET /modules/m1/encounters/e1': room,
  'GET /me': { sub: 'gm', party_treasure: true },
}

const READING = /^(Name|Copy|show|hide|Open|Close|All)/i
// Nothing drawn runs.
function assertSafe(where) {
  assert.equal(window.pwned, undefined, where)
  assert.equal(document.querySelector('script'), null, where)
  for (const el of document.body.querySelectorAll('*')) {
    for (const { name, value } of el.attributes) {
      assert.ok(!name.startsWith('on'), `${where}: <${el.localName} ${name}>`)
      if (/^(href|src|xlink:href|action|formaction)$/.test(name)) assert.ok(!/^\s*(javascript|data|vbscript):/i.test(value), `${where}: ${name}=${value}`)
    }
  }
  assert.equal(document.querySelector('img[src="x"]'), null, where)
}
// And nothing on the page can change the module.
function assertSafeAndLocked(where) {
  assertSafe(where)
  // fdh8c: nothing that looks like a field either; only which variant to preview is theirs to pick.
  for (const el of document.querySelectorAll('.two-pane :is(input, select, textarea)')) {
    assert.ok(el.matches('[type=search], .variant-picker select'), `${where}: ${el.getAttribute('aria-label') || el.outerHTML.slice(0, 90)} can be changed`)
  }
  for (const el of document.querySelectorAll('.two-pane button:not(:disabled)')) {
    const says = el.getAttribute('aria-label') || el.textContent
    assert.ok(READING.test(says) || !/^(\+|×|✕|edit|delete|remove|add|mark|upload|replace|clear|release|push|save|paste|write)/i.test(says.trim()), `${where}: button “${says.slice(0, 60)}”`)
  }
  assert.equal(document.querySelector('[draggable=true], .react-flow__node.draggable, .map-edge-hit, .map-image-controls input'), null, where)
}

test('a module shared to read: hostile text in every field stays text, and nothing can be changed', async () => {
  localStorage.setItem(userKey, SIGNED_IN)
  serve(module1)
  window.history.replaceState({}, '', '/?module=m1&encounter=e1')
  render(<App />)
  for (const tab of ['Config', 'Encounter', 'Exits', 'Room']) {
    fireEvent.click(await screen.findByRole('tab', { name: tab }))
    for (let i = 0; i < 3; i++) for (const b of document.querySelectorAll('.two-pane button[aria-expanded=false]')) fireEvent.click(b) // open every card
    if (tab === 'Encounter') await waitFor(() => assert.ok(document.querySelector('.editor').textContent.split('onerror=').length > 25, 'the text is drawn'))
    assertSafeAndLocked(tab)
  }
  assert.equal(screen.queryByText('Released — read-only.'), null)
  assert.equal(screen.queryByRole('button', { name: 'Run this module' }), null)
  assert.match(screen.getByTestId('shared-by').textContent, /^Shared by Olive/)

  fireEvent.click(screen.getByRole('button', { name: 'About this module' }))
  assert.ok(await screen.findByRole('button', { name: 'Leave this module' }))
  assert.equal(screen.getByTestId('story').textContent.split('onerror=').length, 6) // qkv8e: two titles, two texts, a caption
  assertSafeAndLocked('settings')

  cleanup()
  window.history.replaceState({}, '', '/?module=m1&chapter=c1')
  render(<App />)
  for (const tab of ['Config', 'Summary', 'Map']) {
    fireEvent.click(await screen.findByRole('tab', { name: tab }))
    if (tab === 'Map') await waitFor(() => assert.ok(document.querySelector('.react-flow__node-room') && document.querySelector('.map-image-controls')))
    assertSafeAndLocked(`chapter ${tab}`)
  }
  await new Promise((r) => setTimeout(r, 900)) // past the autosave
  assert.deepEqual(sent, [])
})

// 65f2k: someone who can write put it there, and it's the owner who opens it.
for (const [where, at, routes] of [
  ['module', '?module=m1', {}],
  ['run', '?run=r1', {
    'GET /runs/r1': { id: 'r1', name: 'Tuesday', module_id: 'm1' }, 'GET /runs': [{ id: 'r1', name: 'Tuesday', module_id: 'm1' }],
    'GET /runs/r1/encounters': [{ ...room, id: 'e1' }, { ...room, id: 'e2', content: [] }], 'GET /runs/r1/encounters/e1': room,
  }],
]) {
  test(`hostile text a writer left stays text in the owner’s ${where}`, async () => {
    setAnon(false)
    localStorage.setItem(userKey, SIGNED_IN)
    const mine = { ...shared, access: 'owner', owner_name: '' }
    serve({ ...module1, 'GET /modules': [mine], 'GET /modules/m1': mine, ...routes })
    window.history.replaceState({}, '', `/${at}&encounter=e1`)
    render(<App />)
    for (const tab of ['Config', 'Encounter', 'Exits', 'Room']) {
      fireEvent.click(await screen.findByRole('tab', { name: tab }))
      if (tab === 'Encounter') {
        await waitFor(() => assert.ok(document.querySelector('.editor').textContent.split('onerror=').length > 25, 'the text is drawn'))
        assertSafe('before editing')
        for (const b of document.querySelectorAll('.editor button[aria-label^="edit "]')) fireEvent.click(b)
      }
      for (let i = 0; i < 3; i++) for (const b of document.querySelectorAll('.two-pane button[aria-expanded=false]')) fireEvent.click(b)
      assertSafe(tab)
    }
    fireEvent.click(screen.getByTestId('campaign-settings'))
    await screen.findByTestId('campaign-detail')
    assertSafe('settings')
    cleanup()
    window.history.replaceState({}, '', `/${at}&chapter=c1`)
    render(<App />)
    for (const tab of ['Config', 'Summary', 'Map']) {
      fireEvent.click(await screen.findByRole('tab', { name: tab }))
      if (tab === 'Map') await waitFor(() => assert.ok(document.querySelector('.react-flow__node-room')))
      assertSafe(`chapter ${tab}`)
    }
  })
}

test('the list: shared modules are apart, say whose they are and whether there is a copy, and copying opens it', async () => {
  localStorage.setItem(userKey, SIGNED_IN)
  serve({
    'GET /runs': [],
    'GET /modules/m1': { id: 'm1', name: 'Theirs', access: 'read', owner_name: 'Olive' },
    'GET /modules': [{ id: 'mine', name: 'Mine', access: 'owner', copied_from: 'm1' }, { id: 'm1', name: 'Theirs', access: 'read', owner_name: 'Olive' }],
    'POST /modules/m1/copy': () => [201, { id: 'm9', name: 'Theirs', access: 'owner' }],
  })
  render(<App />)
  const list = within(await screen.findByTestId('shared-modules'))
  assert.ok(list.getByText('By Olive. You can read it, and you have a copy.'))
  assert.equal(screen.queryByRole('button', { name: 'Run Theirs' }), null)
  assert.ok(screen.getByRole('button', { name: 'Run Mine' }))
  assert.equal(list.queryByRole('button', { name: 'Make my own copy of Theirs' }), null)
  fireEvent.click(list.getByRole('button', { name: 'Open my copy of Theirs' }))
  await waitFor(() => assert.match(window.location.search, /module=mine/))
  assert.deepEqual(sent, [], 'opening a copy makes none')

  cleanup()
  window.history.replaceState({}, '', '/?module=m1') // the title bar offers the same two
  render(<App />)
  assert.ok(await screen.findByRole('button', { name: 'Open my copy of Theirs' }))
  fireEvent.click(screen.getByRole('button', { name: 'Make another copy of Theirs' }))
  assert.ok(await screen.findByRole('button', { name: 'Run this module' }))
  assert.match(window.location.search, /module=m9/)
})

test('a link: the token leaves the address, lasts through signing in, and accepting opens the module', async () => {
  let asked
  UserManager.prototype.signinRedirect = async (a) => { asked = a }
  serve({
    ...module1,
    'POST /invites/look': () => [200, { module_name: 'AV', owner_name: 'Olive', name: 'Gus', access: 'read' }],
    'POST /invites/accept': () => [200, shared],
  })
  window.history.replaceState({}, '', '/#join=SECRET')
  render(<App />)
  assert.ok(await screen.findByText(/New here\? Make your account, then open this link again\./))
  assert.equal(window.location.hash, '')
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  assert.ok(!JSON.stringify(asked).includes('SECRET'))
  cleanup()

  localStorage.setItem(userKey, SIGNED_IN) // back from signing in
  render(<App />)
  const name = await screen.findByLabelText('Your name, as Olive will see it')
  assert.equal(name.value, 'Gus')
  assert.deepEqual(sent, [['POST /invites/look', { token: 'SECRET' }]], 'looking accepts nothing')
  fireEvent.change(name, { target: { value: 'Augusta' } })
  fireEvent.click(screen.getByRole('button', { name: 'Accept' }))
  assert.ok(await screen.findByTestId('shared-by'))
  assert.deepEqual(sent.at(-1), ['POST /invites/accept', { token: 'SECRET', name: 'Augusta' }])
  assert.equal(sessionStorage.getItem('eb.join'), null)
  assert.ok(!window.location.href.includes('SECRET'))
})

test('a link that no longer works says so, and opened in a tab already here it still shows', async () => {
  localStorage.setItem(userKey, SIGNED_IN)
  serve(module1)
  render(<App />)
  await screen.findByTestId('shared-modules')
  window.history.replaceState({}, '', '/#join=OLD')
  fireEvent(window, new window.Event('hashchange'))
  assert.match((await screen.findByRole('alert')).textContent, /doesn’t work any more.*Shared with you/)
  assert.equal(sessionStorage.getItem('eb.join'), null, 'a reload doesn’t bring this page back')
  fireEvent.click(screen.getByRole('button', { name: 'Your modules and runs' }))
  assert.ok(await screen.findByTestId('shared-modules'))
  assert.equal(sessionStorage.getItem('eb.join'), null)
})

test('Share: makes a link once, and lists, cancels and removes', async () => {
  localStorage.setItem(userKey, SIGNED_IN)
  let sharing = { owner_name: '', members: [{ id: 'p1', name: 'Ann', access: 'read', joined_at: '2026-12-01T12:00:00Z' }], invites: [] }
  const open = { id: 'i1', name: 'Gus', access: 'read', expires_at: '2027-01-14T12:00:00Z' }
  serve({
    'GET /modules/m2': { id: 'm2', name: 'Mine', access: 'owner' },
    'GET /modules/m2/settings': {}, 'GET /modules/m2/chapters': [], 'GET /modules/m2/encounters': [],
    'GET /modules/m2/sharing': () => [200, sharing],
    'POST /modules/m2/invites': () => { sharing = { ...sharing, owner_name: 'Olive', invites: [open] }; return [201, { ...open, token: 'TOK' }] },
    'DELETE /modules/m2/invites/i1': () => { sharing = { ...sharing, invites: [] }; return [204] },
    'DELETE /modules/m2/invites/i2': () => { sharing = { ...sharing, invites: [], members: [...sharing.members, { id: 'p2', name: 'Bea', access: 'read', joined_at: '2026-12-02T12:00:00Z' }] }; return [404, { error: 'that link was already used or cancelled' }] },
    'DELETE /modules/m2/members/p1': () => { sharing = { ...sharing, members: [] }; return [204] },
  })
  window.history.replaceState({}, '', '/?module=m2')
  render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: 'Share' }))
  const box = within(document.querySelector('.share-dialog'))
  assert.ok(box.getByText(/Only share what you have the right to share\. People you invite can make their own copy, and share that\./))
  fireEvent.change(box.getByLabelText('Your name, as they’ll see it'), { target: { value: 'Olive' } }) // before the list is here: loading it mustn't take the name back
  assert.ok(await box.findByText('Ann'))
  fireEvent.change(box.getByLabelText('Who is it for?'), { target: { value: 'Gus' } })
  fireEvent.click(box.getByRole('button', { name: 'Make a link' }))
  assert.equal((await box.findByLabelText('link for Gus')).value, 'http://localhost/#join=TOK')
  assert.deepEqual(sent, [['POST /modules/m2/invites', { name: 'Gus', access: 'read', owner_name: 'Olive' }]])

  fireEvent.click(await box.findByRole('button', { name: 'Cancel the link for Gus' }))
  await waitFor(() => assert.equal(box.queryByRole('button', { name: 'Cancel the link for Gus' }), null))
  assert.equal(box.queryByLabelText('link for Gus'), null, 'a cancelled link is no longer offered')
  // Bea's link was used while the box was open: say so, and show her.
  sharing = { ...sharing, invites: [{ ...open, id: 'i2', name: 'Bea' }] }
  fireEvent.click(box.getByRole('button', { name: 'Close' }))
  fireEvent.click(screen.getByRole('button', { name: 'Share' }))
  const again = within(document.querySelector('.share-dialog'))
  fireEvent.click(await again.findByRole('button', { name: 'Cancel the link for Bea' }))
  assert.ok(await again.findByRole('button', { name: 'Remove Bea' }))
  assert.match(again.getByRole('alert').textContent, /already used/)
  const asked = []
  window.confirm = (m) => (asked.push(m), true)
  fireEvent.click(again.getByRole('button', { name: 'Remove Ann' }))
  await waitFor(() => assert.equal(again.queryByRole('button', { name: 'Remove Ann' }), null))
  assert.match(asked[0], /Copies they’ve made stay/)
})

test('a copy still being made when its page is left opens nothing, and leaves the next page alone', async () => {
  localStorage.setItem(userKey, SIGNED_IN)
  let finish
  const wait = new Promise((r) => { finish = r })
  const theirs = (id, name) => ({ id, name, access: 'read', owner_name: 'Olive' })
  serve({ ...module1, 'GET /modules': [theirs('m1', 'One'), theirs('m5', 'Two')], 'GET /modules/m1': theirs('m1', 'One'), 'GET /modules/m5/settings': {}, 'GET /modules/m5/chapters': [], 'GET /modules/m5/encounters': [] })
  const answer = globalThis.fetch
  globalThis.fetch = async (url, init) => (String(url).endsWith('/copy') ? (await wait, new Response(JSON.stringify({ id: 'm9', name: 'One', access: 'owner' }), { status: 201 })) : answer(url, init))
  window.history.replaceState({}, '', '/?module=m1')
  render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: 'Make my own copy of One' }))
  fireEvent.click(screen.getByTestId('campaign-switcher'))
  fireEvent.click(await screen.findByRole('button', { name: /^Two/ }))
  assert.equal((await screen.findByRole('button', { name: 'Make my own copy of Two' })).disabled, false)
  finish()
  await new Promise((r) => setTimeout(r, 50))
  assert.match(window.location.search, /module=m5/)
})

test('a link not accepted is dropped by using the builder without signing in', async () => {
  serve({})
  window.history.replaceState({}, '', '/#join=SECRET')
  render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: 'Use without signing in' }))
  await waitFor(() => assert.match(window.location.search, /campaign=local/))
  cleanup()
  render(<App />)
  assert.ok(await screen.findByRole('button', { name: 'Exit' }), 'a reload stays in the builder')
})

test('65f2k: a chapter, or the settings, with a choice left to make says so on other pages, and opens from there', async () => {
  setAnon(false) // the test before this leaves it on
  localStorage.setItem(userKey, SIGNED_IN)
  const mine = { ...shared, name: 'AV', access: 'owner' }
  serve({ ...module1, 'GET /modules': [mine], 'GET /modules/m1': mine, 'GET /modules/m1/chapters': [{ ...chapter, name: 'Level 1' }] })
  window.history.replaceState({}, '', '/?module=m1')
  render(<App />)
  await screen.findByTestId('empty-main')
  const change = { path: ['name'], mine: 'Mine', saved: 'Theirs' }
  act(() => {
    addBothChanged({ key: chKey('module:m1', chapter.id), cid: 'module:m1', id: chapter.id, name: 'Level 1', view: 'chapter' }, [change])
    addBothChanged({ key: modKey('module:m1'), cid: 'module:m1', id: 'module:m1', name: 'AV', view: 'campaign' }, [change])
  })
  const banner = (name) => [...document.querySelectorAll('.both-changed-banner')].find((el) => el.textContent.includes(`“${name}”`))
  fireEvent.click(within(banner('Level 1')).getByRole('button', { name: 'Open it' }))
  assert.match((await screen.findByTestId('both-changed')).textContent, /Chapter name.*Mine/)
  assert.ok(!banner('Level 1') && banner('AV'))
  fireEvent.click(within(banner('AV')).getByRole('button', { name: 'Open it' }))
  await screen.findByTestId('campaign-detail')
  assert.match((await screen.findByTestId('both-changed')).textContent, /Name.*Mine/)
  assert.ok(banner('Level 1') && !banner('AV'))
  fireEvent.click(screen.getByRole('button', { name: 'Keep the other' }))
  assert.equal(screen.queryByTestId('both-changed'), null)
})

test('65f2k: someone who can write changes the rooms, and nothing that is the owner’s', async () => {
  setAnon(false)
  localStorage.setItem(userKey, SIGNED_IN)
  const theirs = { id: 'm1', name: 'AV', access: 'write', owner_name: 'Olive' }
  const plain = { id: 'e1', name: 'Gate', status: 'prepared', content: [], rev: 'r1' }
  let put = () => [200, { ...plain, name: 'Arch', rev: 'r2' }]
  serve({
    ...module1, 'GET /modules': [theirs], 'GET /modules/m1': theirs, 'GET /modules/m1/chapters': [],
    'GET /modules/m1/encounters': [plain], 'GET /modules/m1/encounters/e1': { ...plain, name: 'Gate, by Olive' },
    'PUT /modules/m1/encounters/e1': () => put(),
    'DELETE /modules/m1/encounters/e1': () => [409, { error: 'the owner has started playing this encounter, so only they can delete it' }],
  })
  render(<App />)
  const row = within(await screen.findByTestId('shared-modules'))
  assert.ok(row.getByText(/By Olive\. You can change it/))
  assert.equal(screen.queryByRole('button', { name: 'Run AV' }), null)
  fireEvent.click(row.getByRole('button', { name: 'AV' }))
  assert.match((await screen.findByTestId('shared-by')).textContent, /^Shared by Olive · you can change it$/)
  assert.ok(await screen.findByRole('button', { name: 'Make my own copy of AV' }))
  for (const name of ['Share', /^Run/]) assert.equal(screen.queryByRole('button', { name }), null)

  fireEvent.click(screen.getByTestId('campaign-settings'))
  await screen.findByText('Only Olive can change its name and book.')
  assert.equal(screen.queryByDisplayValue('AV'), null)
  assert.equal(screen.getByLabelText('edition').disabled, false)
  assert.equal(screen.queryByRole('button', { name: /Delete module/ }), null)
  assert.ok(screen.getByRole('button', { name: 'Leave this module' }))

  fireEvent.click(await screen.findByRole('button', { name: /Gate/ }))
  const name = await screen.findByDisplayValue('Gate, by Olive') // not the list's older one
  window.confirm = () => true
  fireEvent.click(screen.getByRole('button', { name: /^Delete/ }))
  assert.ok(await screen.findByText(/owner has started playing this encounter/))
  // Their access is taken back while they type.
  put = () => [403, { error: 'you can only read this module; make your own copy to change or run it' }]
  fireEvent.change(name, { target: { value: 'Arch' } })
  assert.ok(await screen.findByText(/wasn’t saved: you can’t change this module any more\. If your text is still on the page, copy it/, {}, { timeout: 4000 }))
})

test('65f2k: Share gives write access, changes it later, and warns when the module is open to everyone', async () => {
  setAnon(false)
  localStorage.setItem(userKey, SIGNED_IN)
  const WARN = /^This module is open to everyone\. What they write is published too/
  const ann = { id: 'p1', name: 'Ann', access: 'read', joined_at: '2026-12-01T12:00:00Z' }
  serve({
    'GET /modules/m2': { id: 'm2', name: 'Mine', access: 'owner', open: { holder: 'Olive' } },
    'GET /modules/m2/settings': {}, 'GET /modules/m2/chapters': [], 'GET /modules/m2/encounters': [],
    'GET /modules/m2/sharing': () => [200, { owner_name: 'Olive', members: [ann], invites: [] }],
    'POST /modules/m2/invites': () => [201, { id: 'i1', name: 'Gus', access: 'write', expires_at: '2027-01-14T12:00:00Z', token: 'TOK' }],
    'PUT /modules/m2/members/p1': () => { ann.access = ann.access === 'read' ? 'write' : 'read'; return [200, ann] },
  })
  window.history.replaceState({}, '', '/?module=m2')
  render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: 'Share' }))
  const box = within(document.querySelector('.share-dialog'))
  const more = await box.findByRole('button', { name: 'Let them change it: Ann' })
  assert.equal(box.queryByText(WARN), null)
  fireEvent.change(box.getByLabelText('What can they do?'), { target: { value: 'write' } })
  assert.ok(box.getByText(WARN))
  fireEvent.change(box.getByLabelText('Who is it for?'), { target: { value: 'Gus' } })
  fireEvent.click(box.getByRole('button', { name: 'Make a link' }))
  await box.findByLabelText('link for Gus')
  assert.equal(box.getByLabelText('What can they do?').value, 'read', 'the next link starts at read')

  const asked = []
  window.confirm = (m) => (asked.push(m), asked.length > 1)
  fireEvent.click(more)
  more.focus()
  fireEvent.click(more)
  assert.equal(more.disabled, true)
  Object.assign(more, { disabled: false }).blur() // a browser drops the focus of a disabled button; jsdom won't
  more.disabled = true
  assert.equal(document.activeElement, document.body)
  await waitFor(() => assert.equal(document.activeElement, more, 'still on the same button'))
  fireEvent.click(await box.findByRole('button', { name: 'Only let them read: Ann' }))
  assert.ok(await box.findByRole('button', { name: 'Let them change it: Ann' }))
  assert.equal(asked.length, 2, 'asked before giving it, not before taking it back')
  assert.match(asked[0], WARN)
  assert.deepEqual(sent.filter(([op]) => op.includes('/m2/')), [ // not the test before's last try
    ['POST /modules/m2/invites', { name: 'Gus', access: 'write', owner_name: 'Olive' }],
    ['PUT /modules/m2/members/p1', { access: 'write' }], ['PUT /modules/m2/members/p1', { access: 'read' }],
  ])
})

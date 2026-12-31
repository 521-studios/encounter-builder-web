import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react'
import MonsterView from './MonsterView.jsx'
import { setTokenProvider } from '../api/token.js'
import { readFileSync } from 'node:fs'

const realFetch = globalThis.fetch
afterEach(() => {
  cleanup()
  globalThis.fetch = realFetch
})

// h1hn.35: a Monster Lab creature based on a published one carries the Lab's Mods
// ({kind, …}), which EB can't re-apply. It's drawn from its json: no template apply,
// and no EB template or override controls that would rewrite the Lab's ref.
test('a Monster Lab creature based on a published one draws from its json, with no template apply', async () => {
  setTokenProvider(async () => 't')
  const calls = []
  globalThis.fetch = async (url, opts = {}) => {
    calls.push(`${opts.method || 'GET'} ${url}`)
    return { ok: true, status: 200, headers: new Headers({ 'content-type': 'application/json' }), text: async () => '{"results":[],"total":0}', json: async () => ({ results: [], total: 0 }) }
  }
  // A real creature (pfsrd2 Boggard Hunter, renamed as a Lab creature would be).
  const json = JSON.parse(readFileSync(new URL('../../test/fixtures/boggard-hunter-lab.json', import.meta.url)))
  const monster = {
    ref: {
      base: { game_id: 'hunter' },
      modifications: [{ kind: 'template', id: '01LAB', v: 1, params: { game_id: 'elite', name: 'Elite' } }, { kind: 'bonus', id: '01B', v: 1, params: {} }],
      json,
    },
    count: 1,
    loadout: [],
  }
  const changes = []
  const { container } = render(<MonsterView monster={monster} onChange={(m) => changes.push(m)} />)
  await waitFor(() => assert.match(container.textContent, /Altered Hunter/))
  assert.equal(container.textContent.includes('Could not load stat block'), false)
  assert.deepEqual(calls.filter((c) => c.startsWith('POST')), [], 'no template apply')
  assert.equal(screen.queryByTestId('template-select'), null, "EB's template picker would drop the Lab's Mods")
  assert.equal(screen.getByTestId('lab-templates-note').textContent, 'Templates for this creature are added in Monster Lab')
  assert.deepEqual(changes, [], "the Lab's ref is never rewritten")
})

// h1hn.36: identity overrides on a Lab creature, with no stat tweaks; the write keeps the Lab's Mods and json.
test('a Monster Lab creature takes identity overrides, kept after its Mods', async () => {
  setTokenProvider(async () => 't')
  const asked = []
  globalThis.fetch = async (url) => asked.push(url) && ({ ok: true, status: 200, headers: new Headers({ 'content-type': 'application/json' }), text: async () => '{"results":[],"total":0}', json: async () => ({ results: [], total: 0 }) })
  const json = JSON.parse(readFileSync(new URL('../../test/fixtures/boggard-hunter-lab.json', import.meta.url)))
  const mods = [{ kind: 'bonus', id: '01B', v: 1, params: {} }]
  const monster = { ref: { base: { game_id: 'hunter' }, modifications: [...mods, { instance_overrides: { pronouns: 'he/him' } }], json }, count: 1, loadout: [] }
  const changes = []
  const view = (m) => <MonsterView monster={m} onChange={(x) => changes.push(x)} />
  const { rerender } = render(view(monster))
  const alignment = await screen.findByLabelText('alignment')
  assert.equal(screen.getByLabelText('pronouns').value, 'he/him', 'stored overrides load')
  assert.equal(screen.queryByText('+ tweak'), null, 'no stat tweaks on a Lab row')
  fireEvent.change(alignment, { target: { value: 'CE' } })
  const ref = changes.at(-1).ref
  assert.deepEqual(ref.modifications, [...mods, { instance_overrides: { pronouns: 'he/him', alignment: 'CE', initiative: '' } }])
  assert.equal(ref.json, json, "the Lab's block is kept")
  assert.deepEqual(ref.base, { game_id: 'hunter' })
  const before = asked.length
  rerender(view(changes.at(-1)))
  await new Promise((r) => setTimeout(r, 20))
  assert.deepEqual(asked.slice(before), [], 'its own edit does not load the creature again')
})

// kdv8: "→ Remastered" opens that edition's block to read, which links back; the row's
// own ref is untouched. The print sheet leaves the link out.
test("the other edition's link opens its stat block, and print has no link", async () => {
  setTokenProvider(async () => 't')
  const fixture = JSON.parse(readFileSync(new URL('../../test/fixtures/boggard-hunter-lab.json', import.meta.url)))
  const link = (aonid, alternate_type) => ({ type: 'alternate_link', 'game-obj': 'Monsters', aonid, alternate_type })
  const json = { ...fixture, edition: 'legacy', alternate_link: link(3204, 'remastered') }
  const other = { ...fixture, name: 'Remastered Hunter', edition: 'remastered', alternate_link: link(383, 'legacy') }
  const asked = []
  globalThis.fetch = async (url) => {
    const full = /entries\/(.*)\/full/.exec(url)
    if (full) asked.push(full[1])
    const body = full ? (full[1] === 'Monsters:3204' ? other : { ...json, name: 'Legacy Hunter' }) : { results: [], total: 0 }
    return { ok: true, status: 200, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify(body), json: async () => body }
  }
  const proto = window.HTMLDialogElement.prototype
  proto.showModal ??= function () { this.open = true }
  proto.close ??= function () { this.open = false; this.dispatchEvent(new window.Event('close')) }
  const changes = []
  const monster = { ref: { json }, count: 1, loadout: [] }
  const { container, unmount } = render(<MonsterView monster={monster} onChange={(m) => changes.push(m)} />)
  fireEvent.click(await screen.findByText(/→ Remastered/))
  const dialog = container.querySelector('dialog')
  await waitFor(() => assert.match(dialog.textContent, /Remastered Hunter/))
  fireEvent.click(screen.getByText(/→ Legacy/))
  await waitFor(() => assert.match(dialog.textContent, /Legacy Hunter/))
  assert.deepEqual(asked, ['Monsters:3204', 'Monsters:383'])
  fireEvent.click(screen.getByText('Close'))
  await waitFor(() => assert.equal(container.querySelector('dialog'), null))
  assert.deepEqual(changes, [])
  // 47sn: EB doesn't roll, so no number is a button.
  assert.equal(container.querySelector('.Monster__roll'), null)
  unmount()
  const printed = render(<MonsterView monster={monster} onChange={() => {}} disabled print />)
  await waitFor(() => assert.match(printed.container.textContent, /\(Legacy\)/))
  assert.doesNotMatch(printed.container.textContent, /→/)
})

// hvag7: a spell's name on a stat block opens the spell under its line, on the row's block and
// on the other edition's. The print sheet leaves names as text.
test('a spell name opens its card in the stat block; a failure can be tried again; print has no button', async () => {
  const fixture = JSON.parse(readFileSync(new URL('../../test/fixtures/boggard-hunter-lab.json', import.meta.url)))
  const spell = (name, aonid) => ({ type: 'stat_block_section', subtype: 'spell', name, links: [{ type: 'link', name, 'game-obj': 'Spells', aonid }] })
  const casting = {
    type: 'stat_block_section', subtype: 'offensive_action', offensive_action_type: 'spells', name: 'Occult Prepared Spells',
    spells: { type: 'stat_block_section', subtype: 'spells', name: 'Occult Prepared Spells', spell_list: [{ type: 'stat_block_section', subtype: 'spell_list', level: 3, level_text: '3rd', spells: [spell('fear', 1), spell('haste', 3)] }] },
  }
  const caster = (extra) => {
    const c = structuredClone(fixture)
    c.stat_block.offense.offensive_actions = [casting]
    return { ...c, ...extra }
  }
  const json = caster({ edition: 'legacy', alternate_link: { type: 'alternate_link', 'game-obj': 'Monsters', aonid: 9, alternate_type: 'remastered' } })
  const card = (name, text) => ({ name, 'game-obj': 'Spells', edition: 'remastered', spell: { rank: 3, text } })
  const routes = {
    'by-aonid/Spells/1': { entry: { entry_id: 'e-fear', game_id: 'shared' }, versions: [] },
    'entries/e-fear/full': card('Fear', 'You plant fear.'),
    'entries/Monsters:9/full': caster({ name: 'Other Hunter', alternate_link: undefined }),
  }
  setTokenProvider(async () => 't')
  globalThis.fetch = async (url) => {
    const hit = Object.keys(routes).find((k) => url.endsWith(k))
    const missing = !hit && url.includes('by-aonid')
    const body = hit ? routes[hit] : missing ? { error: 'not found' } : { results: [], total: 0 }
    return { ok: !missing, status: missing ? 404 : 200, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify(body), json: async () => body }
  }
  const proto = window.HTMLDialogElement.prototype
  proto.showModal ??= function () { this.open = true }
  proto.close ??= function () { this.open = false; this.dispatchEvent(new window.Event('close')) }
  const monster = { ref: { json }, count: 1, loadout: [] }
  const changes = []
  const { container, unmount } = render(<MonsterView monster={monster} onChange={(m) => changes.push(m)} />)
  const nameIn = (el, name) => [...el.querySelectorAll('.Monster__link')].find((x) => x.textContent === name)

  fireEvent.click(await screen.findByRole('button', { name: 'fear' }))
  await waitFor(() => assert.match(container.querySelector('.Monster__rule').textContent, /You plant fear/))
  assert.equal(container.querySelector('dialog'), null)
  fireEvent.click(nameIn(container, 'fear'))
  assert.equal(container.querySelector('.Monster__rule'), null)

  fireEvent.click(nameIn(container, 'haste'))
  assert.equal((await screen.findByRole('alert')).textContent, 'Couldn’t load haste.')
  Object.assign(routes, { 'by-aonid/Spells/3': { entry: { entry_id: 'e-haste' }, versions: [] }, 'entries/e-haste/full': card('Haste', 'You quicken.') })
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await waitFor(() => assert.match(container.querySelector('.Monster__rule').textContent, /You quicken/))

  fireEvent.click(screen.getByText(/→ Remastered/))
  await waitFor(() => assert.match(container.querySelector('dialog').textContent, /Other Hunter/))
  const other = container.querySelector('dialog')
  fireEvent.click(nameIn(other, 'fear'))
  await waitFor(() => assert.match(other.querySelector('.Monster__rule').textContent, /You plant fear/))
  assert.deepEqual(changes, [], 'reading changes nothing')
  unmount()

  const printed = render(<MonsterView monster={monster} onChange={() => {}} disabled print />)
  await waitFor(() => assert.match(printed.container.textContent, /haste/))
  assert.equal(printed.container.querySelector('.Monster__link'), null)
})

const answers = (routes) => {
  setTokenProvider(async () => 't')
  globalThis.fetch = async (url, opts = {}) => {
    const hit = Object.entries(routes).find(([k]) => String(url).includes(k))
    const body = hit ? (typeof hit[1] === 'function' ? await hit[1](opts) : hit[1]) : { results: [], total: 0 }
    if (body === 500) return { ok: false, status: 500, headers: new Headers(), text: async () => '{}', json: async () => ({}) }
    const text = typeof body === 'string' ? body : JSON.stringify(body)
    return { ok: true, status: 200, headers: new Headers({ 'content-type': 'application/json' }), text: async () => text, json: async () => JSON.parse(text) }
  }
}
const hunter = () => JSON.parse(readFileSync(new URL('../../test/fixtures/boggard-hunter-lab.json', import.meta.url)))
const changed = (el) => [...el.querySelectorAll('.Monster__changed, .Monster__added')].map((x) => x.textContent)

// 2f45
test('a creature changed in the Lab marks what differs from the book, and lists its templates', async () => {
  const book = hunter()
  const json = hunter()
  json.stat_block.defense.ac.value += 2
  json.stat_block.statistics.skills.splice(0, 0, { ...json.stat_block.statistics.skills[0], name: 'Warfare Lore', value: 31 })
  const monster = {
    ref: { base: { game_id: 'hunter', version: '1.4' }, modifications: [{ kind: 'template', id: '01A', v: 1, params: { game_id: 'T:elite', version: '1.0', name: 'Elite' } }], json },
    count: 1,
    loadout: [],
  }
  answers({ '/entries/hunter/full?version=1.4': book, '/entries/hunter/full': 500, '/entries/T:elite/full?version=1.0': { name: 'Elite', edition: 'remastered', description: 'x' }, '/entries/T:elite/full': { name: 'Latest' } })
  const { container, unmount } = render(<MonsterView monster={monster} onChange={() => {}} disabled print />)
  await waitFor(() => assert.ok(changed(container).length))
  const marks = changed(container).join('|')
  assert.match(marks, new RegExp(String(json.stat_block.defense.ac.value)))
  assert.match(marks, /31/)
  assert.ok(!changed(container).some((t) => t.includes(`+${book.stat_block.statistics.skills[0].value}`)), 'a skill that only moved along is not marked')
  assert.match(container.textContent, /Elite Template/)
  assert.doesNotMatch(container.textContent, /aren’t marked|Latest/)
  assert.ok(screen.getAllByTitle('Modified by Elite').length)
  unmount()

  const titled = (more) => {
    const r = render(<MonsterView monster={{ ...monster, lab_record: {}, ...more }} onChange={() => {}} disabled print />)
    const title = r.container.querySelector('.Monster__name').textContent
    r.unmount()
    return title
  }
  assert.equal(titled(), `Elite ${book.name}`, 'the title is the row’s name')
  assert.equal(titled({ nickname: 'Bob' }), 'Bob')

  const two = { ...monster, ref: { ...monster.ref, modifications: [...monster.ref.modifications, { kind: 'bonus', id: '01B', v: 1, params: {} }] } }
  const both = render(<MonsterView monster={two} onChange={() => {}} disabled />)
  assert.ok((await screen.findAllByTitle('Modified by Monster Lab')).length, 'one of several changes is not credited with all')
  both.unmount()

  answers({ '/entries/': 500 })
  const plain = render(<MonsterView monster={monster} onChange={() => {}} disabled />)
  await waitFor(() => assert.match(plain.container.textContent, /Warfare Lore/))
  await new Promise((done) => setTimeout(done, 50))
  assert.doesNotMatch(plain.container.textContent, /Could not load/, 'without the book it only goes unmarked')
  assert.deepEqual(changed(plain.container), [])
  assert.ok(await screen.findByText(/changes aren’t marked/))
  assert.match(plain.container.textContent, /Elite Template/, 'named even when its text is missing')

  answers({ '/entries/hunter/full': book })
  plain.rerender(<MonsterView monster={{ ref: { game_id: 'hunter' }, adjustment: 'none', count: 1, loadout: [] }} onChange={() => {}} disabled />)
  await waitFor(() => assert.doesNotMatch(plain.container.textContent, /Warfare Lore/))
  assert.doesNotMatch(plain.container.textContent, /Elite Template|aren’t marked/, 'nothing left of the creature before')
})

// 9bvc
for (const [adjustment, name] of [['elite', 'Elite'], ['weak', 'Weak']]) test(`a row with the old ${name} adjustment shows ${name} numbers, and a change keeps them as a template`, async () => {
  const book = hunter()
  const elite = hunter()
  elite.stat_block.defense.ac.value += 2
  const patches = { applied_patches: [{ change_category: 'ac', operations: [{ op: 'replace', path: '/stat_block/defense/ac/value', value: elite.stat_block.defense.ac.value }] }] }
  const early = []
  const part = (name, v) => `--b\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${JSON.stringify(v)}\r\n`
  answers({
    '/entries/hunter/full': book,
    '/entries/T:it/full': { name },
    '/templates/apply': async () => {
      await screen.findByText(/Creature 7/) // the plain block is up
      early.push(screen.queryByLabelText('pronouns'))
      return `${part('patches', patches)}${part('creature', elite)}--b--`
    },
    'type=monster_templates': { results: [{ game_id: 'T:other', name, edition: 'neither' }, { game_id: 'T:it', name, edition: book.edition }], total: 2 },
  })
  const changes = []
  const { container } = render(<MonsterView monster={{ ref: { game_id: 'hunter' }, adjustment, count: 1, loadout: [] }} onChange={(m) => changes.push(m)} />)
  await waitFor(() => assert.match(changed(container).join('|'), new RegExp(String(elite.stat_block.defense.ac.value))))
  assert.deepEqual(changes, [], 'opening it changes nothing')
  assert.deepEqual(early, [null], 'nothing to edit until the template is on')
  assert.equal(container.querySelector('.Monster__name').textContent, `${name} ${book.name}`)
  fireEvent.change(await screen.findByLabelText('pronouns'), { target: { value: 'she/her' } })
  assert.equal(changes[0].adjustment, 'none')
  assert.deepEqual(changes[0].ref.modifications.map((m) => m.template_game_id).filter(Boolean), ['T:it'])
})

test('an old Elite row whose template is missing says so, not the plain numbers', async () => {
  answers({ '/entries/hunter/full': hunter() })
  const { container } = render(<MonsterView monster={{ ref: { game_id: 'hunter' }, adjustment: 'elite', count: 1, loadout: [] }} onChange={() => {}} />)
  await waitFor(() => assert.match(container.textContent, /Could not load stat block: couldn’t find the elite template/))
})

// c59n: a creature on a table keeps the picker.
test('a template list or a template that fails says so inline, and the stat block stays', async () => {
  const list = { results: [{ game_id: 'T:it', name: 'Elite', edition: hunter().edition }], total: 1 }
  const row = { ref: { game_id: 'hunter' }, adjustment: 'none', count: 1, loadout: [] }
  answers({ '/entries/hunter/full': hunter(), 'type=monster_templates': 500 })
  const { unmount } = render(<MonsterView monster={row} onChange={() => {}} />)
  await screen.findByText(/The templates didn’t load/)
  assert.ok(screen.getByText(/^Perception/))
  unmount()

  const changes = []
  answers({ '/entries/hunter/full': hunter(), '/templates/apply': 500, 'type=monster_templates': list })
  render(<MonsterView monster={row} onChange={(m) => changes.push(m)} />)
  await screen.findByRole('option', { name: 'Elite' })
  assert.equal(screen.queryByText(/The templates didn’t load/), null)
  fireEvent.change(screen.getByTestId('template-select'), { target: { value: 'T:it' } })
  assert.match((await screen.findByRole('alert')).textContent, /^Could not add the Elite template. Try again.$/)
  assert.ok(screen.getByText(/^Perception/))
  assert.deepEqual(changes, [], 'the row is as it was')
  assert.equal(screen.getByTestId('template-select').disabled, false, 'it can be tried again')
})

// quck.5.4: the Unseen Servant monster and spell share a game_id.
test('a creature and its templates load and save by entry id', async () => {
  const part = (name, v) => `--b\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${JSON.stringify(v)}\r\n`
  const applied = []
  answers({
    '/entries/c1/full': hunter(),
    'type=monster_templates': { results: [{ entry_id: 't1', game_id: 'T:it', name: 'Elite', edition: hunter().edition }], total: 1 },
    '/templates/apply': ({ body }) => (applied.push(JSON.parse(body).template_game_id), `${part('patches', { applied_patches: [] })}${part('creature', hunter())}--b--`),
  })
  const ref = { entry_id: 'c1', game_id: 'shared' }
  let row = { ref, adjustment: 'none', count: 1, loadout: [] }
  const { unmount } = render(<MonsterView monster={row} onChange={(m) => (row = m)} />)
  await screen.findByRole('option', { name: 'Elite' })
  fireEvent.change(screen.getByTestId('template-select'), { target: { value: 't1' } })
  await waitFor(() => assert.ok(row.ref.base))
  assert.deepEqual([row.ref.base, row.ref.modifications], [ref, [{ template_entry_id: 't1', template_game_id: 'T:it', template_name: 'Elite' }]])
  unmount()
  const { unmount: close } = render(<MonsterView monster={row} onChange={() => {}} />)
  await screen.findByTestId('template-tag')
  close()
  render(<MonsterView monster={{ ref, adjustment: 'elite', count: 1, loadout: [] }} onChange={() => {}} />)
  await screen.findByTestId('template-tag')
  assert.deepEqual(applied, ['t1', 't1', 't1'], 'when added, when opened again, and for an old Elite row')
})

test('a Monster Lab creature’s own template is fetched by entry id', async () => {
  const asked = []
  answers({ '/entries/': hunter() })
  const answer = globalThis.fetch
  globalThis.fetch = (url, opts) => (asked.push(String(url)), answer(url, opts))
  const step = { kind: 'template', id: '01A', v: 1, params: { entry_id: 't1', game_id: 'T:it', version: '1.0', name: 'Elite' } }
  render(<MonsterView monster={{ ref: { base: { entry_id: 'c1', game_id: 'shared', version: '1.4' }, modifications: [step], json: hunter() }, count: 1, loadout: [] }} onChange={() => {}} />)
  await waitFor(() => assert.ok(asked.some((u) => u.includes('/entries/t1/'))))
  assert.ok(asked.some((u) => u.includes('/entries/c1/')))
  assert.deepEqual(asked.filter((u) => /entries\/(shared|T:it)/.test(u)), [])
})

// 5fixa: Elite and Weak change a finished creature's numbers.
test('a template goes under Elite or Weak, which are applied again over it', async () => {
  const part = (name, v) => `--b\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${JSON.stringify(v)}\r\n`
  const template = (name) => ({ game_id: `T:${name}`, name, edition: hunter().edition })
  const applied = []
  let fails = null
  answers({
    '/entries/hunter/full': { ...hunter(), on: '' },
    'type=monster_templates': { results: ['Elite', 'Weak', 'Ghoul', 'Vampire'].map(template), total: 4 },
    '/templates/apply': ({ body }) => {
      const { creature, template_game_id: id } = JSON.parse(body)
      if (id === fails) return 500
      const on = `${creature.on}>${id.slice(2)}`
      applied.push(on)
      return `${part('patches', { applied_patches: [] })}${part('creature', { ...creature, on })}--b--`
    },
  })
  let row = { ref: { game_id: 'hunter' }, adjustment: 'none', count: 1, loadout: [] }
  render(<MonsterView monster={row} onChange={(m) => (row = m)} />)
  await screen.findByRole('option', { name: 'Elite' })
  const add = async (name) => {
    fireEvent.change(screen.getByTestId('template-select'), { target: { value: `T:${name}` } })
    await waitFor(() => assert.equal(screen.getByTestId('template-select').disabled, false))
  }
  const saved = () => [row.ref.modifications.map((m) => m.template_name).join(), row.ref.json.on]
  await add('Vampire')
  await add('Elite')
  assert.deepEqual(saved(), ['Vampire,Elite', '>Vampire>Elite'])
  applied.length = 0
  await add('Ghoul')
  assert.deepEqual(saved(), ['Vampire,Ghoul,Elite', '>Vampire>Ghoul>Elite'])
  assert.deepEqual(applied, ['>Vampire>Ghoul', '>Vampire>Ghoul>Elite'], 'what is below stays as it was')
  await add('Weak')
  assert.deepEqual(saved(), ['Vampire,Ghoul,Elite,Weak', '>Vampire>Ghoul>Elite>Weak'], 'Weak itself goes last')
  await add('Vampire')
  assert.deepEqual(saved(), ['Vampire,Ghoul,Vampire,Elite,Weak', '>Vampire>Ghoul>Vampire>Elite>Weak'], 'under the first of them')

  const before = row
  fails = 'T:Weak'
  await add('Ghoul')
  assert.match(screen.getByRole('alert').textContent, /^Could not add the Ghoul template/)
  assert.equal(row, before, 'a later one that fails leaves the row as it was')
  assert.equal(screen.getAllByTestId('template-tag').length, 5)
})

test('a failed template leaves the tweaks error up, each goes once it works, and nothing is removed mid-add', async () => {
  const part = (name, v) => `--b\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${JSON.stringify(v)}\r\n`
  const ok = `${part('patches', { applied_patches: [] })}${part('creature', hunter())}--b--`
  const template = (name) => ({ game_id: `T:${name}`, name, edition: hunter().edition })
  let addsFail = false
  let tweaksFail = false
  let gate = null
  answers({
    '/entries/hunter/full': hunter(),
    'type=monster_templates': { results: [template('Elite'), template('Weak')], total: 2 },
    '/templates/apply': async ({ body }) => {
      const adding = /"T:(Elite|Weak)"/.test(body)
      if (adding) await gate
      return (adding ? addsFail : tweaksFail) ? 500 : ok
    },
  })
  let row = { ref: { game_id: 'hunter' }, adjustment: 'none', count: 1, loadout: [] }
  render(<MonsterView monster={row} onChange={(m) => (row = m)} />)
  await screen.findByRole('option', { name: 'Elite' })
  const add = (name) => fireEvent.change(screen.getByTestId('template-select'), { target: { value: `T:${name}` } })
  const tags = () => screen.queryAllByTestId('template-tag').map((t) => t.textContent.replace('×', ''))
  const settled = () => waitFor(() => assert.equal(screen.getByTestId('template-select').disabled, false))
  add('Elite')
  await waitFor(() => assert.deepEqual(tags(), ['Elite']))
  await settled()

  tweaksFail = true
  fireEvent.click(screen.getByRole('button', { name: '+ tweak' }))
  fireEvent.change(screen.getByLabelText('tweak 1 stat'), { target: { value: 'AC' } })
  fireEvent.change(screen.getByLabelText('tweak 1 amount'), { target: { value: '2' } })
  await screen.findByText(/^Could not apply the overrides’ tweaks/)
  addsFail = true
  add('Weak')
  await screen.findByText('Could not add the Weak template. Try again.')
  assert.ok(screen.getByText(/^Could not apply the overrides’ tweaks/), 'still true')

  tweaksFail = addsFail = false
  let open
  gate = new Promise((r) => (open = r))
  add('Weak')
  await waitFor(() => assert.equal(screen.getByTestId('template-select').disabled, true))
  fireEvent.click(screen.getByRole('button', { name: 'Remove Elite' }))
  assert.deepEqual(tags(), ['Elite'])
  open()
  await waitFor(() => assert.deepEqual(tags(), ['Elite', 'Weak']))
  await settled()
  assert.deepEqual(screen.queryAllByRole('alert'), [])
  gate = new Promise((r) => (open = r))
  add('Elite')
  await waitFor(() => assert.equal(screen.getByTestId('template-select').disabled, true))
  fireEvent.click(screen.getByRole('button', { name: 'Clear all' }))
  assert.deepEqual(tags(), ['Elite', 'Weak'])
  open()
  await settled()
  fireEvent.click(screen.getByRole('button', { name: 'Clear all' }))
  assert.deepEqual(tags(), [])
  assert.deepEqual(row.ref.modifications.map((m) => m.template_game_id).filter(Boolean), [])
})

// lkvo2: the text under the creature's own name stays open whatever the row calls it; other sections keep their headings.
test('a nickname leaves the creature’s own text open', async () => {
  const text = (name, words) => ({ name, type: 'section', text: words })
  const json = { ...JSON.parse(readFileSync(new URL('../../test/fixtures/boggard-hunter-lab.json', import.meta.url))), name: 'Evil Mage', sections: [text('Evil Mage', 'Reads by candlelight.'), text('Habitat', 'Old towers.')] }
  answers({})
  const headings = (more) => {
    const { container, unmount } = render(<MonsterView monster={{ ref: { json }, count: 1, loadout: [], ...more }} onChange={() => {}} disabled />)
    const found = [...container.querySelectorAll('.Monster__section-title')].map((h) => h.textContent.trim())
    assert.match(container.textContent, /Reads by candlelight/)
    unmount()
    return found
  }
  for (const more of [{}, { nickname: 'Glizzlegus' }]) {
    const found = headings(more)
    assert.equal(found.length, 1, JSON.stringify([more, found]))
    assert.match(found[0], /Habitat/)
  }
})

test('a book creature renamed in Monster Lab has its own text open too', async () => {
  const json = JSON.parse(readFileSync(new URL('../../test/fixtures/boggard-hunter-lab.json', import.meta.url)))
  assert.notEqual(json.name, json.sections[0].name)
  answers({ '/entries/hunter/full': { ...json, name: json.sections[0].name } })
  const { container } = render(<MonsterView monster={{ ref: { base: { game_id: 'hunter' }, modifications: [{ kind: 'bonus', id: '01B', v: 1, params: {} }], json }, count: 1, loadout: [] }} onChange={() => {}} disabled />)
  await waitFor(() => assert.ok(container.querySelector('.Monster__section-text')))
  assert.doesNotMatch([...container.querySelectorAll('.Monster__section-title')].map((h) => h.textContent).join(), /Boggard Hunter/)
  assert.match(container.querySelector('.Monster__name').textContent, /Altered Hunter/)
})

// j7cc4: nobody can open a section on paper.
test('the print sheet’s block starts with the creature’s own sections open', async () => {
  const json = { ...JSON.parse(readFileSync(new URL('../../test/fixtures/boggard-hunter-lab.json', import.meta.url))), sections: [{ name: 'Habitat', type: 'section', text: 'Old towers.' }] }
  answers({})
  const view = (print) => render(<MonsterView monster={{ ref: { json }, count: 1, loadout: [] }} onChange={() => {}} disabled print={print} />)
  const { unmount } = view(false)
  await screen.findByRole('button', { name: 'Habitat', expanded: false })
  unmount()
  view(true)
  await screen.findByRole('button', { name: 'Habitat', expanded: true })
  assert.ok(screen.getByText(/Old towers/))
})

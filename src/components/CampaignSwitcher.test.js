import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react'
import CampaignSwitcher from './CampaignSwitcher.jsx'

// 6i52: the title bar. The name opens the switcher (✓ on the current one, the whole
// list last); the Module / Run chip opens the settings page.
const realFetch = globalThis.fetch
afterEach(() => {
  cleanup()
  globalThis.fetch = realFetch
})
const res = (obj) => ({ ok: true, status: 200, text: async () => JSON.stringify(obj) })
function stub() {
  globalThis.fetch = async (url) => {
    const u = String(url)
    if (u.endsWith('/modules')) return res([{ id: 'm1', name: 'Abomination Vaults' }, { id: 'm2', name: 'Plaguestone' }])
    if (u.endsWith('/runs')) return res([{ id: 'r1', name: 'Tuesday group', module_id: 'm1' }])
    return res({})
  }
}
const module1 = { id: 'module:m1', kind: 'module', name: 'Abomination Vaults', moduleId: 'm1' }

test('the name opens the list: ✓ on the current module, runs say whose; picking another opens it', async () => {
  stub()
  const calls = { open: [], all: 0, settings: 0 }
  render(<CampaignSwitcher campaign={module1} onOpen={(c) => calls.open.push(c)} onAll={() => calls.all++} onSettings={() => calls.settings++} />)
  const name = screen.getByTestId('campaign-switcher')
  assert.equal(name.getAttribute('aria-expanded'), 'false')
  fireEvent.click(name)
  const menu = screen.getByTestId('switch-menu')
  const here = await within(menu).findByRole('button', { current: true })
  assert.match(here.textContent, /✓Abomination VaultsModule/)
  assert.match(within(menu).getByText('Tuesday group').closest('button').textContent, /Run of Abomination Vaults/)
  fireEvent.click(here) // the current one: just closes
  assert.equal(screen.queryByTestId('switch-menu'), null)
  assert.equal(calls.open.length, 0)
  fireEvent.click(name)
  fireEvent.click(await screen.findByText('Tuesday group'))
  assert.deepEqual([calls.open[0].kind, calls.open[0].runId, calls.open[0].moduleName], ['run', 'r1', 'Abomination Vaults'])
  fireEvent.click(name)
  fireEvent.click(screen.getByTestId('switch-all'))
  assert.equal(calls.all, 1)
  fireEvent.click(screen.getByTestId('campaign-settings')) // the Module chip
  assert.equal(calls.settings, 1)
  assert.equal(screen.getByTestId('campaign-kind').textContent, 'Module')
})

test('Escape and a click outside close the list; a failed load says so', async () => {
  globalThis.fetch = async () => ({ ok: false, status: 500, text: async () => '{"error":"boom"}' })
  render(<CampaignSwitcher campaign={module1} onOpen={() => {}} onAll={() => {}} onSettings={() => {}} />)
  fireEvent.click(screen.getByTestId('campaign-switcher'))
  assert.match((await screen.findByRole('alert')).textContent, /Couldn’t load/)
  fireEvent.keyDown(document, { key: 'Escape' })
  assert.equal(screen.queryByTestId('switch-menu'), null)
  fireEvent.click(screen.getByTestId('campaign-switcher'))
  fireEvent.mouseDown(document.body)
  assert.equal(screen.queryByTestId('switch-menu'), null)
})

test('the no-sign-in builder has nothing to switch to: its name opens the settings', () => {
  let settings = 0
  render(<CampaignSwitcher campaign={{ id: 'local', name: 'My encounters' }} anon onOpen={() => {}} onAll={() => {}} onSettings={() => settings++} />)
  assert.equal(screen.queryByTestId('campaign-switcher'), null)
  fireEvent.click(screen.getByTestId('campaign-settings'))
  assert.equal(settings, 1)
})

test('a run: Run chip and "of <module>"; the open list is expanded and closes on the chip; Escape gives focus back', async () => {
  stub()
  let settings = 0
  const run = { id: 'run:r1', kind: 'run', name: 'Tuesday group', runId: 'r1', moduleId: 'm1', moduleName: 'Abomination Vaults' }
  render(<CampaignSwitcher campaign={run} onOpen={() => {}} onAll={() => {}} onSettings={() => settings++} />)
  assert.equal(screen.getByTestId('campaign-kind').textContent, 'Run')
  assert.equal(screen.getByText('of Abomination Vaults').tagName, 'SPAN')
  const name = screen.getByTestId('campaign-switcher')
  fireEvent.click(name)
  assert.equal(name.getAttribute('aria-expanded'), 'true')
  await screen.findByText('Plaguestone')
  fireEvent.mouseDown(screen.getByTestId('campaign-settings')) // outside the name and its list
  fireEvent.click(screen.getByTestId('campaign-settings'))
  assert.equal(screen.queryByTestId('switch-menu'), null)
  assert.equal(settings, 1)
  fireEvent.click(name)
  screen.getByTestId('switch-all').focus()
  fireEvent.keyDown(document, { key: 'Escape' })
  assert.equal(document.activeElement, name)
})

test('a run named like its module says just "Run" in the list', async () => {
  globalThis.fetch = async (url) =>
    res(String(url).endsWith('/modules') ? [{ id: 'm1', name: 'AV' }] : String(url).endsWith('/runs') ? [{ id: 'r1', name: 'AV', module_id: 'm1' }] : {})
  render(<CampaignSwitcher campaign={module1} onOpen={() => {}} onAll={() => {}} onSettings={() => {}} />)
  fireEvent.click(screen.getByTestId('campaign-switcher'))
  const rows = await screen.findAllByText('AV')
  assert.deepEqual(rows.map((r) => r.closest('button').textContent), ['✓AVModule', 'AVRun'])
})

test('Design: Modules and Runs headings; the ✓ row scrolls into view; the ▼ keeps to the name', async () => {
  stub()
  const scrolled = []
  const orig = Element.prototype.scrollIntoView
  Element.prototype.scrollIntoView = function () { scrolled.push(this.textContent) }
  try {
    const run = { id: 'run:r1', kind: 'run', name: 'Tuesday group', runId: 'r1', moduleId: 'm1', moduleName: 'Abomination Vaults' }
    render(<CampaignSwitcher campaign={run} onOpen={() => {}} onAll={() => {}} onSettings={() => {}} />)
    const name = screen.getByTestId('campaign-switcher')
    assert.match(name.textContent, /Tuesday group\u00a0▼/)
    fireEvent.click(name)
    await screen.findByText('Plaguestone')
    assert.deepEqual([...document.querySelectorAll('.switch-group')].map((g) => g.textContent), ['Modules', 'Runs'])
    assert.deepEqual(scrolled, ['✓Tuesday groupRun of Abomination Vaults'])
  } finally {
    Element.prototype.scrollIntoView = orig
  }
})

test("zo82: a run's title bar names its module's book, muted; no book, no line", () => {
  const run = { id: 'run:r1', kind: 'run', name: 'Tuesday group', runId: 'r1', moduleId: 'm1', moduleName: 'Abomination Vaults' }
  render(<CampaignSwitcher campaign={{ ...run, moduleSource: { name: 'Abomination Vaults Player’s Guide' } }} onOpen={() => {}} onAll={() => {}} onSettings={() => {}} />)
  assert.ok(screen.getByText('Book: Abomination Vaults Player’s Guide').classList.contains('muted'))
  cleanup()
  render(<CampaignSwitcher campaign={run} onOpen={() => {}} onAll={() => {}} onSettings={() => {}} />)
  assert.equal(screen.queryByText(/^Book:/), null)
})

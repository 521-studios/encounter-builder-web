import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import MonsterLine from './MonsterLine.jsx'
import { buildInput } from '../model.js'

afterEach(() => cleanup())

const img = { key: 'maps/m/encounters/e/a.webp', url: '/maps/m/encounters/e/a.webp' }
const row = (extra) => ({ ref: { json: { name: 'Bog Thing' } }, count: 3, nickname: 'Specter', adjustment: 'none', ...extra })
function show(monster, { images = {}, ...props } = {}) {
  const got = []
  const all = { fromFile: async () => img, fromLink: async () => img, ...images }
  const view = render(<MonsterLine monster={monster} images={all} onChange={(m) => got.push(m)} onRemove={() => {}} {...props} />)
  return { got, view }
}

test('a link is fetched by the server and saves on the row by itself', async () => {
  const links = []
  const { got } = show(row(), { images: { fromLink: async (l) => (links.push(l), img) } })
  fireEvent.click(screen.getByRole('button', { name: 'Add image' }))
  const box = screen.getByRole('textbox', { name: /paste a link/ })
  assert.ok(screen.getByRole('button', { name: 'Get image' }).disabled)
  fireEvent.change(box, { target: { value: ' https://x.test/a.png ' } })
  fireEvent.keyDown(box, { key: 'Enter' })
  await waitFor(() => assert.equal(got.length, 1))
  assert.deepEqual(links, ['https://x.test/a.png'])
  assert.deepEqual(got[0], row({ image: img }))
  await waitFor(() => assert.equal(screen.queryByRole('group', { name: 'Image for Specter' }), null)) // the box closes
})

test('a refused link keeps what was typed, says why, and saves nothing', async () => {
  const { got } = show(row(), { images: { fromLink: async () => { throw new Error('That link isn’t an image') } } })
  fireEvent.click(screen.getByRole('button', { name: 'Add image' }))
  const box = screen.getByRole('textbox', { name: /paste a link/ })
  assert.ok(box.closest('[data-report-hide]'), 'a signed link stays out of a problem report')
  fireEvent.change(box, { target: { value: 'https://x.test/page' } })
  fireEvent.click(screen.getByRole('button', { name: 'Get image' }))
  assert.match((await screen.findByRole('alert')).textContent, /isn’t an image/)
  assert.equal(box.value, 'https://x.test/page')
  assert.deepEqual(got, [])
})

test('a chosen file saves; while it works the controls are off', async () => {
  let finish
  const { got } = show(row(), { images: { fromFile: () => new Promise((r) => (finish = r)) } })
  fireEvent.click(screen.getByRole('button', { name: 'Add image' }))
  const pick = screen.getByLabelText('Choose a file')
  fireEvent.change(pick, { target: { files: [new File(['x'], 'boss.png', { type: 'image/png' })] } })
  assert.match(screen.getByRole('status').textContent, /Getting the image/)
  assert.ok(pick.disabled)
  finish(img)
  await waitFor(() => assert.deepEqual(got, [row({ image: img })]))
})

test('a slow upload leaves the focus where the GM went, and shows a failure in a closed box', async () => {
  let done, fail
  const images = { fromFile: () => new Promise((r, j) => ((done = r), (fail = j))) }
  show(row(), { images })
  const add = screen.getByRole('button', { name: 'Add image' })
  const start = () => {
    fireEvent.click(add)
    fireEvent.change(screen.getByLabelText('Choose a file'), { target: { files: [new File(['x'], 'a.png', { type: 'image/png' })] } })
  }
  start()
  const count = screen.getByRole('spinbutton')
  count.focus()
  done(img)
  await waitFor(() => assert.equal(screen.queryByRole('group', { name: 'Image for Specter' }), null))
  assert.equal(document.activeElement, count)

  start()
  fireEvent.click(add) // closes it
  assert.equal(screen.queryByRole('group', { name: 'Image for Specter' }), null)
  fail(new Error('Try again.'))
  assert.match((await screen.findByRole('alert')).textContent, /Try again/)
})

test('with an image, the thumbnail opens replace and remove', () => {
  const { got } = show(row({ image: img }))
  assert.equal(screen.queryByRole('button', { name: 'Add image' }), null)
  fireEvent.click(screen.getByRole('button', { name: 'Image for Specter' }))
  fireEvent.click(screen.getByRole('button', { name: 'Remove image' }))
  assert.equal(got[0].image, undefined)
})

test('Escape closes the box from the button and from inside it', () => {
  show(row())
  const add = screen.getByRole('button', { name: 'Add image' })
  for (const from of [() => add, () => screen.getByRole('textbox', { name: /paste a link/ })]) {
    fireEvent.click(add)
    fireEvent.keyDown(from(), { key: 'Escape' })
    assert.equal(screen.queryByRole('group', { name: 'Image for Specter' }), null)
    assert.equal(document.activeElement, add)
  }
})

test('read-only and signed-out rows show the picture without controls; a broken one shows nothing', () => {
  const { view } = show(row({ image: img }), { disabled: true })
  const pic = screen.getByAltText('Image for Specter')
  assert.equal(screen.queryByRole('button', { name: /Image for/ }), null)
  fireEvent.error(pic)
  assert.equal(screen.queryByAltText('Image for Specter'), null)
  view.unmount()
  render(<MonsterLine monster={row()} onChange={() => {}} onRemove={() => {}} />)
  assert.equal(screen.queryByRole('button', { name: 'Add image' }), null)
})

test('saving an encounter keeps the row image', () => {
  const input = buildInput({ name: 'J2', content: [{ id: 'r', type: 'monster', monster: row({ image: img }) }] })
  assert.equal(input.content[0].monster.image.key, img.key)
})

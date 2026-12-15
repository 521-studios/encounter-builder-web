import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { ImageEditor } from './ContentEditors.jsx'
import EncounterContent from './EncounterContent.jsx'

afterEach(() => cleanup())

const img = { key: 'maps/g/encounters/e/a.png', url: '/maps/g/encounters/e/a.png', caption: 'The altar', alt: 'an altar' }

test('ImageEditor: picking a file uploads and persists the key; caption and alt persist on change', async () => {
  const calls = []
  const upload = async () => ({ key: 'maps/g/encounters/e/b.png', url: '/maps/g/encounters/e/b.png', width: 1, height: 1 })
  render(<ImageEditor image={{ key: '', caption: '', alt: '' }} upload={upload} onChange={(v) => calls.push(v)} onRemove={() => {}} />)
  assert.ok(screen.getByText('No image picked yet.'))
  const file = new File(['x'], 'b.png', { type: 'image/png' })
  fireEvent.change(document.querySelector('input[type="file"]'), { target: { files: [file] } })
  await new Promise((r) => setTimeout(r, 0))
  assert.deepEqual(calls.at(-1), { key: 'maps/g/encounters/e/b.png', url: '/maps/g/encounters/e/b.png', caption: '', alt: '' })
  fireEvent.change(screen.getByLabelText('image caption'), { target: { value: 'Altar' } })
  assert.equal(calls.at(-1).caption, 'Altar')
  fireEvent.change(screen.getByLabelText('image alt text'), { target: { value: 'an altar' } })
  assert.equal(calls.at(-1).alt, 'an altar')
})

test('ImageEditor: released shows the image and caption, no controls', () => {
  render(<ImageEditor image={img} disabled onChange={() => {}} onRemove={() => {}} />)
  assert.equal(screen.getByAltText('an altar').getAttribute('src'), img.url)
  assert.ok(screen.getByText('The altar'))
  assert.equal(screen.queryByLabelText('image caption'), null)
  assert.equal(document.querySelector('input[type="file"]'), null)
})

test('EncounterContent offers Image only when uploads are possible', () => {
  const base = { content: [], entryOf: () => null, released: false, siblings: [], onOpenEncounter() {}, onSetItem() {}, onAdd() {}, onRemove() {}, onReorder() {} }
  const { unmount } = render(<EncounterContent {...base} />)
  assert.equal(screen.queryByRole('button', { name: 'Image', hidden: true }), null)
  unmount()
  render(<EncounterContent {...base} uploadImage={async () => ({})} />)
  assert.ok(screen.getByRole('button', { name: 'Image', hidden: true }))
})

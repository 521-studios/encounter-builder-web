import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import { ModuleFields } from './PageCite.jsx'

// b5vd: a module's name is edited on its settings page, beside its book.
const realFetch = globalThis.fetch
afterEach(() => {
  cleanup()
  globalThis.fetch = realFetch
})
const mod = { id: 'module:m1', kind: 'module', moduleId: 'm1', name: 'Untitled module', source: { name: 'Old Book', page: 4 } }
function stub() {
  const puts = []
  globalThis.fetch = (url, init) => {
    const body = JSON.parse(init.body)
    return new Promise((resolve) => {
      puts.push({ body, answer: (status = 200) => resolve({ ok: status < 400, status, text: async () => JSON.stringify(status < 400 ? { id: 'm1', ...body } : { error: 'nope' }) }) })
    })
  }
  return puts
}
const type = (label, value) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
  fireEvent.blur(screen.getByLabelText(label))
}

test('ModuleFields: a fresh module has its name selected', () => {
  render(<ModuleFields module={mod} onChange={() => {}} fresh />)
  const name = screen.getByLabelText('module name')
  assert.equal(document.activeElement, name)
  assert.equal(name.selectionEnd - name.selectionStart, 'Untitled module'.length)
})

test('ModuleFields: a book edit made while the name is saving keeps the new name', async () => {
  const puts = stub()
  const changes = []
  render(<ModuleFields module={mod} onChange={(m) => changes.push(m)} />)
  type('module name', ' Sunless Vault ')
  await waitFor(() => assert.equal(puts.length, 1))
  assert.deepEqual(puts[0].body, { name: 'Sunless Vault', source: { name: 'Old Book', page: 4 } })
  type('book', 'New Book')
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(puts.length, 1) // waits its turn
  puts[0].answer()
  await waitFor(() => assert.equal(puts.length, 2))
  assert.deepEqual(puts[1].body, { name: 'Sunless Vault', source: { name: 'New Book', page: 4 } })
  puts[1].answer()
  await waitFor(() => assert.equal(changes.length, 2))
  assert.equal(changes[1].name, 'Sunless Vault')
})

test('ModuleFields: an empty name is never saved; a failed save says so and can be retried', async () => {
  const puts = stub()
  render(<ModuleFields module={mod} onChange={() => {}} />)
  type('module name', '  ')
  assert.match(screen.getByRole('alert').textContent, /Name is required/)
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(puts.length, 0)
  type('module name', 'Vault')
  await waitFor(() => assert.equal(puts.length, 1))
  puts[0].answer(500)
  await screen.findByText(/nope/)
  fireEvent.keyDown(screen.getByLabelText('module name'), { key: 'Enter' })
  await waitFor(() => assert.equal(puts.length, 2))
  puts[1].answer()
})

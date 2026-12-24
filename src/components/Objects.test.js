import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { ObjectEditor } from './Objects.jsx'
import { objectStatLine, emptyContentItem, toEncounterInput } from '../model.js'

afterEach(cleanup)

test('28se objectStatLine: the book order, unset stats drop out', () => {
  assert.equal(objectStatLine({ ac: 10, hardness: 2, hp: 3 }), 'AC 10; Hardness 2, HP 3')
  assert.equal(objectStatLine({ ac: 10, hardness: 2, hp: 12, bt: 6 }), 'AC 10; Hardness 2, HP 12 (BT 6)')
  assert.equal(objectStatLine({ hardness: 5 }), 'Hardness 5')
  assert.equal(objectStatLine({ bt: 4 }), 'BT 4')
  assert.equal(objectStatLine({}), '')
})

test('28se an object row saves trimmed name/text and only the stats that are set', () => {
  const item = { ...emptyContentItem('object'), object: { name: ' Throne ', ac: 10, hardness: '2', hp: 3, bt: 0, text: ' Collapses. ' } }
  const input = toEncounterInput({ name: 'x', content: [item] })
  assert.deepEqual(input.content[0].object, { name: 'Throne', ac: 10, hardness: 2, hp: 3, text: 'Collapses.' })
})

test('28se ObjectEditor edits name and a stat', () => {
  let last
  render(<ObjectEditor object={{ name: '', text: '' }} onChange={(o) => (last = o)} onRemove={() => {}} />)
  fireEvent.change(screen.getByLabelText('object name'), { target: { value: 'Throne' } })
  assert.equal(last.name, 'Throne')
  fireEvent.change(screen.getByLabelText('object Hardness'), { target: { value: '2' } })
  assert.equal(last.hardness, 2)
  fireEvent.change(screen.getByLabelText('object Broken Threshold'), { target: { value: '6' } }) // full name, not bare "BT"
  assert.equal(last.bt, 6)
})

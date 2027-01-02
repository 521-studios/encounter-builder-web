import { test } from 'node:test'
import assert from 'node:assert/strict'
import { errorMessage } from './errors.js'
import { ApiError } from './client.js'

test('errorMessage prefers the API body error over the generic message', () => {
  const e = new ApiError(400, { error: 'monster[0]: ref must reference content' })
  assert.equal(errorMessage(e), 'monster[0]: ref must reference content')
})

test('errorMessage falls back to message when body has no error field', () => {
  const e = new ApiError(500, 'plain text body')
  assert.equal(errorMessage(e), 'API request failed: 500')
})

test('errorMessage handles plain Errors and non-errors', () => {
  assert.equal(errorMessage(new Error('boom')), 'boom')
  assert.equal(errorMessage('nope'), 'nope')
})

test('errorMessage shows an auth error description, not its RFC 6750 code', () => {
  const e = new ApiError(403, { error: 'insufficient_scope', error_description: 'this API token needs the eb.write scope', scope: 'eb.write' })
  assert.equal(errorMessage(e), 'this API token needs the eb.write scope')
})

test('errorMessage says in plain words that a creature is too big', () => {
  assert.equal(errorMessage(new ApiError(400, { error: 'content[3]: lab_record is over 96 KB' })), 'that change makes the creature too big to save')
})

test('errorMessage says too many requests in plain words, not the raw answer (woq45)', () => {
  assert.equal(errorMessage(new ApiError(429, { Reason: 'ReservedFunctionConcurrentInvocationLimitExceeded', Type: 'User', message: 'Rate Exceeded.' })), 'Too many requests. Wait a minute, then try again.')
})

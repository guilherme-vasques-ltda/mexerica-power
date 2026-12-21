import assert from 'node:assert/strict'
import { test } from 'node:test'

import { rejectedResponsesImage } from './responses-image-rejection.ts'

const error = {
  type: 'invalid_request_error',
  code: 'unsupported_value',
  param: 'input[1].content[0].type',
  message: 'The selected model does not support images.',
}

const classify = (body: unknown, status = 400, contentType = 'application/json') =>
  rejectedResponsesImage(Response.json(body, { status }), contentType)

test('only explicit image-validation errors before any output allow retry', async () => {
  assert.equal(await classify({ error }), true)
  assert.equal(await classify({ error: { ...error, code: 'invalid_image' } }, 422), true)
  for (const reply of [
    { error: { ...error, type: 'authentication_error' } },
    { error: { ...error, param: 'tools[0].type' } },
    { error: { ...error, code: 'image_content_policy_violation' } },
    { error: { ...error, code: 'context_length_exceeded' } },
    { error, usage: { input_tokens: 0 } },
    { error: { ...error, message: 'a'.repeat(5000) } },
  ])
    assert.equal(await classify(reply), false)
  for (const status of [401, 403, 429, 500]) assert.equal(await classify({ error }, status), false)
  assert.equal(await classify({ error }, 400, 'text/event-stream'), false)
})

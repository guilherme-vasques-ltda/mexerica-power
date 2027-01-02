import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { isSeenNotice } from './notice-wire.ts'

const base = { id: randomUUID(), check: randomUUID(), what: 'other' }
const crop = 'data:image/jpeg;base64,AAAA'

test('the bar gets who receives the picture, or what is around the place', () => {
  assert.ok(isSeenNotice({ ...base, kind: 'picture', to: 'Maps', service: 'Claude' }))
  assert.ok(isSeenNotice({ ...base, kind: 'press', to: null, crop }))
  assert.ok(isSeenNotice({ ...base, kind: 'point', to: null, crop }))
})

test('a question with a part missing, or an image from elsewhere, is not shown', () => {
  for (const wrong of [
    { ...base, kind: 'picture', to: 'Maps' },
    { ...base, kind: 'picture', to: null, service: 'Claude' },
    { ...base, kind: 'press', to: null },
    { ...base, kind: 'press', to: null, crop: 'https://example.com/a.jpg' },
    { ...base, kind: 'send', to: null, crop },
    { ...base, kind: 'press', to: null, crop, message: 'x' },
    null,
  ])
    assert.equal(isSeenNotice(wrong), false)
})

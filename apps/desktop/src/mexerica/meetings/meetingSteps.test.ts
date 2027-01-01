import assert from 'node:assert/strict'
import { test } from 'node:test'

import { meetingSteps } from './meetingSteps.ts'

test('identifies steps by normalized text, quote and occurrence', () => {
  const read = (rows: string) => meetingSteps(`Next steps\n${rows}`, 'Next steps')
  const base = read('- Café\n  “Cliente A”\n- Café\n  “Cliente B”\n- Café\n  “Cliente A”')
  const edited = read(
    '- Cafe\u0301\r\n  "Cliente   B"\r\n* Café\n  “Cliente A”\n- Café\n  “Cliente A”',
  )

  assert.equal(new Set(base.map(({ id }) => id)).size, 3)
  assert.deepEqual(
    edited.map(({ id }) => id),
    [base[1]?.id, base[0]?.id, base[2]?.id],
  )
})

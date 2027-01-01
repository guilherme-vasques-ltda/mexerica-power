// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { orderAnswerFiles, photoMarker } from './photoText.ts'

const photo = (id: string) => ({ id, inline: true })

test('a ready photo whose text draft disappeared is kept as a regular attachment', () => {
  const first = photo('10000000-0000-0000-0000-000000000000')
  const kept = photo('20000000-0000-0000-0000-000000000000')
  const ordinary = { id: 'document' }
  const result = orderAnswerFiles(`Use ${photoMarker(kept.id)}.`, [first, kept, ordinary])

  assert.deepEqual(result, {
    text: 'Use [Image #1].',
    ordered: [kept, first, ordinary],
  })
  assert.deepEqual(orderAnswerFiles('', [first]), { text: '', ordered: [first] })
})

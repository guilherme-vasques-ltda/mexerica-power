import assert from 'node:assert/strict'
import { test } from 'node:test'

import { fromServerPreview, heldInFull } from './held.ts'

test('a message rebuilt from the server preview is not held in full; one sent here is', () => {
  const item = fromServerPreview({ id: 'from-elsewhere', text: 'preview', filePaths: [] })

  assert.equal(item.id, 'from-elsewhere')
  assert.equal(heldInFull('from-elsewhere'), false)
  assert.equal(heldInFull('sent-here'), true)
})

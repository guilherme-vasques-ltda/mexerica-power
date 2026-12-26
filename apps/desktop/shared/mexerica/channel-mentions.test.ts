// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { botChip, channelMentionFields } from './channel-mentions.ts'

test('the wire format keeps the original ids for people and the explicit intent for each Bot', () => {
  assert.deepEqual(channelMentionFields(), {})
  assert.deepEqual(channelMentionFields(['ana']), { mentions: ['ana'] })
  assert.deepEqual(channelMentionFields([botChip('a', 'wake'), 'ana', botChip('b', 'reference')]), {
    mentions: ['ana'],
    botMentions: [
      { id: 'a', mode: 'wake' },
      { id: 'b', mode: 'reference' },
    ],
  })
})

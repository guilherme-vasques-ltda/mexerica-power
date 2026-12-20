import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  chatPreviewSettingsPatch,
  parseChatPreviewSettings,
} from '../../../shared/mexerica/chat-previews.ts'

test('visuals: the switch shows only when the server has it', () => {
  assert.deepEqual(parseChatPreviewSettings({ linkPreviews: true, maps: true }), {
    linkPreviews: true,
    maps: true,
  })
  assert.deepEqual(parseChatPreviewSettings({ linkPreviews: true, maps: true, visuals: false }), {
    linkPreviews: true,
    maps: true,
    visuals: false,
  })
  assert.deepEqual(parseChatPreviewSettings({ linkPreviews: false, visuals: 'off' }), {
    linkPreviews: false,
  })
})

test('visuals: a change sends the visuals switch alone, so an older server keeps the others', () => {
  assert.deepEqual(chatPreviewSettingsPatch({ visuals: false }), { visuals: false })
  assert.deepEqual(chatPreviewSettingsPatch({ visuals: 0, maps: true }), { maps: true })
})

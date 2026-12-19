import assert from 'node:assert/strict'
import { test } from 'node:test'

import { clampIncognitoWidth, incognitoPanel, setIncognitoPanel } from './incognito-panel.ts'

test('incognito opens for one Bot, closes unexpanded, and keeps a sane width', () => {
  assert.deepEqual(incognitoPanel(), { bot: null, expanded: false, width: 400 })
  setIncognitoPanel({ bot: 'bot-1', expanded: true })
  assert.deepEqual(incognitoPanel(), { bot: 'bot-1', expanded: true, width: 400 })
  setIncognitoPanel({ bot: null })
  assert.equal(incognitoPanel().expanded, false)
  setIncognitoPanel({ bot: 'bot-1', width: 5000 })
  assert.equal(incognitoPanel().width, 960)
  assert.equal(clampIncognitoWidth(10), 320)
})

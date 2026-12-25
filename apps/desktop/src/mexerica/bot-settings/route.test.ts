import assert from 'node:assert/strict'
import { test } from 'node:test'

import { botEditorTarget, resolveBotEditor } from './route.ts'

test("a Bot's editor has one key per tab, and it comes back as it went", () => {
  assert.equal(botEditorTarget('bot-1'), 'bots.list#general/bot-1')
  for (const bot of ['bot-1', 'agent:a/b#c', 'ação 1'])
    assert.deepEqual(resolveBotEditor(botEditorTarget(bot, 'connections')), {
      bot,
      tab: 'connections',
    })
})

test('an unknown tab lands on General; a key without a Bot is not an editor', () => {
  assert.deepEqual(resolveBotEditor('bots.list#later/bot-1'), { bot: 'bot-1', tab: 'general' })
  for (const key of ['bots.list', 'bots.list#general', 'bots.list#general/', 'bots.list#general/%'])
    assert.equal(resolveBotEditor(key), undefined, key)
})

test('a link can open the Skills tab of a specific Bot', () => {
  assert.deepEqual(resolveBotEditor(botEditorTarget('my-bot', 'skills')), {
    bot: 'my-bot',
    tab: 'skills',
  })
})

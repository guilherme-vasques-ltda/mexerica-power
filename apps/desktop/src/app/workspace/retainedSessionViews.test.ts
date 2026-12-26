// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { retainSessionViews } from './retainedSessionViews.ts'

const task = { teamId: 'team', sessionId: 'task', channel: false, readOnly: false }
const bot = { ...task, sessionId: 'bot-chat', channel: true }

test('Bots and Tasks retain independent views through repeated switches and kind checks', () => {
  const first = retainSessionViews({}, task)
  const second = retainSessionViews(first, bot)

  assert.equal(second.agent, first.agent, 'opening Bots must not replace the mounted Task')
  assert.equal(second.channelId, 'bot-chat')
  assert.equal(retainSessionViews(second, task), second)
  assert.equal(retainSessionViews(second, { ...task, channel: undefined }), second)
  assert.equal(retainSessionViews(second, bot), second)
})

test('new tasks, audit locks and team changes remain isolated', () => {
  const both = retainSessionViews(retainSessionViews({}, bot), task)
  const draft = retainSessionViews(both, { ...task, sessionId: null })

  assert.equal(draft.agent?.sessionId, null)
  assert.equal(draft.channelId, both.channelId)
  assert.equal(retainSessionViews(both, { ...task, readOnly: true }).agent?.readOnly, true)
  assert.deepEqual(retainSessionViews(both, { ...task, teamId: 'other', channel: undefined }), {
    teamId: 'other',
  })
})

test('Berga has one draft owner when moving between the main chat, a Bot and a personal page', () => {
  const session = { ...task, sessionId: 'berga' }
  const main = retainSessionViews({}, session)
  const hidden = retainSessionViews(main, bot)
  const beside = retainSessionViews(hidden, { ...bot, companionId: 'berga' })

  assert.equal(beside.agent, undefined)
  assert.equal(beside.channelId, bot.sessionId)
  const expanded = retainSessionViews(beside, session)

  assert.equal(expanded.agent?.sessionId, 'berga')
  assert.notEqual(expanded.agent, main.agent)
  assert.equal(retainSessionViews(expanded, { ...session, companionId: 'berga' }).agent, undefined)
  assert.equal(retainSessionViews(hidden, { ...bot, companionId: 'other' }), hidden)
})

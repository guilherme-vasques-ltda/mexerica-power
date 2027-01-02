// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setImmediate } from 'node:timers/promises'

import { createPanelResults } from './panel-result.ts'

import type { WebContents } from 'electron'

test('only the actual user message in the latest panel request has a HUD target', async (t) => {
  const place = { teamId: 'team', conversationId: 'chat' }
  const binding = { ...place, userId: 'owner', deviceId: 'computer' }
  const sent: { messageId: string; finish: () => void }[] = []
  const { chat, target } = createPanelResults({
    start(args) {
      const { id } = args.messages[0] as { id: string }

      return new Promise<void>((finish) => sent.push({ messageId: id, finish }))
    },
    abort: async () => sent.at(-1)?.finish(),
    locale: () => 'en',
    publish: () => {},
    giveBack: () => {},
  })

  t.after(() => chat.end())
  const panel = {} as WebContents
  const scope = target(() => panel)
  const missing = target(() => undefined)

  assert.equal(scope(binding, 'unknown'), undefined)
  chat.ask(place, 'First example')
  await setImmediate()
  const first = sent[0]!.messageId
  const signal = scope(binding, first)?.signal

  assert.ok(signal && !signal.aborted)
  assert.equal(scope(binding, first)?.sender, panel)
  assert.equal(scope(binding, 'wrong'), null)
  assert.equal(missing(binding, first), null)
  assert.equal(scope({ ...binding, conversationId: 'other' }, first), undefined)
  assert.equal(scope({ ...binding, teamId: 'other' }, first), undefined)
  chat.ask(place, 'Second example')
  assert.equal(signal.aborted, false)
  assert.equal(sent.length, 1)
  sent[0]!.finish()
  await setImmediate()
  assert.equal(signal.aborted, true)
  assert.equal(scope(binding, first), null)
  const second = sent[1]!.messageId
  const active = scope(binding, second)?.signal

  assert.ok(active && !active.aborted)
  chat.end()
  assert.equal(active.aborted, true)
  assert.equal(scope(binding, second), undefined)
})

test('only the active message written through the panel in Act can authorize Chrome', async () => {
  const place = { teamId: 'team', conversationId: 'chat' }
  const grant = {
    userId: 'owner',
    deviceId: 'computer',
    conversationId: 'chat',
    sessionId: 'stay',
    generation: 3,
    mode: 'act' as const,
  }
  let seen = ''
  let finish = () => {}
  const { chat, fromHumanInAct } = createPanelResults({
    start(args) {
      assert.equal('chromeAsk' in args, false)
      seen = (args.messages[0] as { id: string }).id

      return new Promise<void>((resolve) => {
        finish = resolve
      })
    },
    abort: async () => finish(),
    locale: () => 'en',
    publish: () => {},
    giveBack: () => {},
  })

  chat.ask(place, 'Read the page', false, { ...grant, mode: 'show' })
  await setImmediate()
  assert.equal(fromHumanInAct(place, grant, seen), null)
  finish()
  await setImmediate()
  const quiet = chat.help(place, 'A saved request')

  assert.ok(quiet)
  await setImmediate()
  assert.equal(fromHumanInAct(place, grant, quiet.messageId), null)
  finish()
  await quiet.ended
  chat.ask(place, 'Read the page', false, grant)
  await setImmediate()
  const permit = fromHumanInAct(place, grant, seen)

  assert.ok(permit)
  assert.equal(fromHumanInAct(place, { ...grant, generation: 4 }, seen), null)
  assert.equal(fromHumanInAct(place, { ...grant, mode: 'show' }, seen), null)
  assert.equal(fromHumanInAct({ ...place, teamId: 'other' }, grant, seen), null)
  assert.equal(fromHumanInAct(place, grant, 'other-message'), null)
  finish()
  await setImmediate()
  assert.equal(permit.aborted, true)
  assert.equal(fromHumanInAct(place, grant, seen), null)
})

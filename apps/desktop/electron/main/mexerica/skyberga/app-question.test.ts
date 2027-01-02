// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { appQuestion } from './app-question.ts'

import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { HoldFor, SkybergaHold } from './hold.ts'

const grant: SkybergaGrant = {
  userId: 'u',
  deviceId: 'd',
  conversationId: 'chat',
  sessionId: 'session',
  generation: 1,
  mode: 'act',
}

function rig(answer: Awaited<ReturnType<SkybergaHold['wait']>>) {
  const asked: HoldFor[] = []
  const deps = {
    runtime: { controller: { signalFor: () => new AbortController().signal } },
    hold: {
      wait: async (_grant: SkybergaGrant, what: HoldFor) => {
        asked.push(what)

        return answer
      },
    },
  }

  return {
    asked,
    ask: (body: Record<string, unknown>, mode: SkybergaGrant['mode'] = 'act') =>
      appQuestion(deps, { ...grant, mode }, body),
  }
}

test('a yes is a yes, a no is a no, and anything else is neither', async () => {
  const access = { ask: 'access', app: 'notes' }

  assert.equal(await rig({ grant, lookAgain: false }).ask(access), 'yes')
  assert.equal(await rig('cancelled').ask(access), 'no')
  for (const other of ['interrupted', 'notice_unavailable', null] as const)
    assert.equal(await rig(other).ask(access), null)
})

test('it asks only what it knows, and never while it only shows', async () => {
  const r = rig({ grant, lookAgain: false })

  for (const body of [
    { ask: 'access', app: 'contacts' },
    { ask: 'send', app: 'notes', title: 'x' },
    { ask: 'delete', app: 'reminders' },
    { ask: 'change', app: 'reminders', title: ' \u200e ' },
  ])
    assert.equal(await r.ask(body), null)
  assert.equal(await r.ask({ ask: 'access', app: 'notes' }, 'show'), null)
  assert.deepEqual(r.asked, [])
  await r.ask({ ask: 'access', app: 'calendar' })
  await r.ask({ ask: 'delete', app: 'reminders', title: 'Pagar\na luz' })
  await r.ask({ ask: 'change', app: 'reminders', title: 'a'.repeat(90) })
  assert.deepEqual(r.asked, [
    { kind: 'app_access', what: 'other', to: 'calendar' },
    { kind: 'delete', what: 'other', to: 'Pagar a luz' },
    { kind: 'change', what: 'other', to: `${'a'.repeat(59)}…` },
  ])
})

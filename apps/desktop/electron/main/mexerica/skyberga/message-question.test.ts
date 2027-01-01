// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The question before a message goes: it shows what the field holds, and its yes is for that alone.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { asksFirst } from './click-question.ts'
import { fakeMac, fakeSession } from './fake-mac.ts'
import { messageShown } from './message-text.ts'
import { textFingerprint } from './step-draft.ts'
import { readWorkSteps } from './work-step.ts'

import type { ActionIntent } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { FakeMac } from './fake-mac.ts'
import type { Hold } from './hold.ts'

const LIST = [
  { action: 'open_app', app: 'Messenger' },
  { action: 'type', role: 'AXTextField', label: 'Message', text: 'Oi da IA' },
  {
    action: 'click',
    role: 'AXButton',
    label: 'Deliver',
    ends: 'send',
    what: 'message',
    to: 'Bia',
  },
]

async function send(
  reads: () => string | null,
  answer: (hold: { accept: (id: string) => void }, now: Hold) => void = (hold, { id }) =>
    hold.accept(id),
  draft?: (mac: FakeMac) => void,
) {
  const mac = fakeMac()

  mac.message = reads
  draft?.(mac)
  const session = await fakeSession(mac, { bar: false })
  const asked: Hold[] = []

  session.hold.subscribe((now) => {
    if (!now) return
    asked.push(now)
    session.hold.shown(now.id, now.check)
    answer(session.hold, now)
  })
  const id = randomUUID()

  session.steps.start(session.controller.grant()!, 'turn', id, readWorkSteps(LIST)!)
  const report = await session.steps.wait(id, 15_000)

  return { mac, asked, report }
}

test('10 of 10 show what the field holds, never what the AI wrote, and who gets it', async () => {
  for (let n = 0; n < 10; n++) {
    const text = `Oi, Bia! Número ${n}`
    const { asked, mac } = await send(() => text)

    assert.deepEqual(
      asked.map(({ kind, what, to, message }) => [kind, what, to, message]),
      [['send', 'message', 'Bia', text]],
    )
    assert.equal(mac.sent.length, 1)
  }
})

test('a message changed while it was asked is asked about again, and goes once', async () => {
  let text = 'Oi da IA'
  const { asked, mac } = await send(
    () => text,
    (hold, { id }) => {
      text = 'Oi, Bia'
      hold.accept(id)
    },
    (fake) => {
      // The same field is proved again right before the press, by what it held at the yes.
      fake.checkDraft = (draft) => draft.text === textFingerprint(text)
    },
  )

  assert.deepEqual(
    asked.map(({ message }) => message),
    ['Oi da IA', 'Oi, Bia'],
  )
  assert.equal(mac.sent.length, 1)
})

test('a message that can no longer be read after the yes does not go', async () => {
  let text: string | null = 'Oi'
  const { asked, mac, report } = await send(
    () => text,
    (hold, { id }) => {
      text = null
      hold.accept(id)
    },
  )

  assert.equal(asked.length, 1)
  assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
  assert.equal(mac.sent.length, 0)
})

test('a password is not shown, and a field nobody can read leaves the question as it was', async () => {
  const secret = await send(() => 'a senha é girassol')

  assert.equal(secret.asked[0]?.message, null)
  assert.doesNotMatch(JSON.stringify(secret.asked), /girassol/)
  const unread = await send(() => null)

  assert.equal(Object.hasOwn(unread.asked[0]!, 'message'), false)
  assert.deepEqual([secret.mac.sent.length, unread.mac.sent.length], [1, 1])
})

test('a click that came alone asks the same way', async () => {
  const intent = {
    action: 'click',
    args: { button: 'left' },
    target: { semantic: { role: 'AXButton', redactedLabel: 'Send' } },
  } as unknown as ActionIntent
  const signal = new AbortController().signal
  const ask = async (texts: (string | null)[]) => {
    const asked: unknown[] = []
    const question = asksFirst(
      () => ({
        wait: async (_, { message }) => {
          asked.push(message)

          return { grant: intent.grant, lookAgain: false }
        },
      }),
      async () => messageShown(texts.shift() ?? null),
    )(intent)

    return [await question!(signal), asked]
  }

  assert.deepEqual(await ask(['Oi', 'Oi']), [true, ['Oi']])
  assert.deepEqual(await ask(['Oi', 'Olá', 'Olá']), [true, ['Oi', 'Olá']])
  assert.deepEqual(await ask(['Oi', null]), ['changed', ['Oi']])
})

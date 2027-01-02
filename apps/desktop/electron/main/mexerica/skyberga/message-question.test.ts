// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The question before a message goes: it shows what the field holds, and its yes is for that alone.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { fakeMac, fakeSession } from './fake-mac.ts'
import { askShowing, messageShown, readShown } from './message-text.ts'
import { textFingerprint } from './step-draft.ts'
import { readWorkSteps } from './work-step.ts'

import type { FakeMac } from './fake-mac.ts'
import type { Hold } from './hold.ts'
import type { MessageRead } from './message-text.ts'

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
  reads: () => MessageRead,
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

test('a message with something that is not text is left to the person, also when it came meanwhile', async () => {
  for (const [first, then, cards] of [
    ['Veja \ufffc hoje', 'Veja \ufffc hoje', []],
    ['\ufffc', '\ufffc', []],
    ['Oi', 'Oi \ufffc', ['Oi']],
  ] as const) {
    let text: string = first
    const { asked, mac, report } = await send(
      () => text,
      (hold, { id }) => {
        text = then
        hold.accept(id)
      },
      (fake) => {
        fake.checkDraft = (draft) => first === then || draft.text === textFingerprint(text)
      },
    )

    assert.deepEqual(
      asked.map(({ message }) => message),
      cards,
    )
    assert.equal(report?.steps.at(-1)?.reason, 'locked')
    assert.equal(mac.sent.length, 0)
  }
})

test('a password is not shown, and a field nobody can read leaves the question as it was', async () => {
  const secret = await send(() => 'a senha é girassol')

  assert.equal(secret.asked[0]?.message, null)
  assert.doesNotMatch(JSON.stringify(secret.asked), /girassol/)
  const unread = await send(() => null)

  assert.equal(Object.hasOwn(unread.asked[0]!, 'message'), false)
  assert.deepEqual([secret.mac.sent.length, unread.mac.sent.length], [1, 1])
})

test('asked again each time the message is another one, and never on a text that left', async () => {
  const ask = async (texts: (string | null)[]) => {
    const asked: unknown[] = []
    const held = await askShowing(
      { kind: 'send', what: 'message', to: 'Bia' },
      async () => messageShown(texts.shift() ?? null),
      async ({ message }) => {
        asked.push(message)

        return { grant: 1 }
      },
    )

    return [held, asked]
  }

  assert.deepEqual(await ask(['Oi', 'Oi']), [{ grant: 1 }, ['Oi']])
  assert.deepEqual(await ask(['Oi', 'Olá', 'Olá']), [{ grant: 1 }, ['Oi', 'Olá']])
  assert.deepEqual(await ask(['Oi', null]), ['changed', ['Oi']])
  assert.deepEqual(await ask(['Oi \ufffc']), ['partial', []])
  assert.deepEqual(await ask(['Oi', 'Oi \ufffc']), ['partial', ['Oi']])
})

const beside = (names: string[] | null, text = 'Oi', mark = JSON.stringify(names)) => ({
  text,
  beside: { names, mark },
})

test('what goes with the message is in the question by its name, and text alone asks as before', async () => {
  const photo = await send(() => beside(['praia.jpg', 'contrato final.docx']))
  const plain = await send(() => beside([]))

  assert.deepEqual(photo.asked[0]?.files, ['praia.jpg', 'contrato final.docx'])
  assert.deepEqual(
    plain.asked.map(({ message, files }) => [message, files]),
    [['Oi', undefined]],
  )
  assert.deepEqual([photo.mac.sent.length, plain.mac.sent.length], [1, 1])
})

test('what cannot be told or shown whole beside the message is not asked about, and nothing goes', async () => {
  for (const names of [
    null,
    ['a'.repeat(201)],
    ['foto\u202egpj.exe'],
    ['a senha é girassol.txt'],
  ]) {
    const { asked, mac, report } = await send(() => beside(names))

    assert.equal(asked.length, 0)
    assert.equal(report?.steps.at(-1)?.reason, 'locked')
    assert.equal(mac.sent.length, 0)
  }
})

test('10 of 10: what comes or leaves after the yes undoes that yes', async () => {
  const photo = ['praia.jpg']
  const cases: [MessageRead, MessageRead, (string[] | undefined)[], number][] = [
    [beside([]), beside(photo), [undefined, photo], 1],
    [beside(photo), beside([]), [photo, undefined], 1],
    [beside(photo), beside(['outra.jpg']), [photo, ['outra.jpg']], 1],
    [beside(photo), beside(photo, 'Oi', 'another photo'), [photo, photo], 1],
    [beside(photo), beside([...photo, 'b.pdf']), [photo, [...photo, 'b.pdf']], 1],
    [beside([]), beside(null), [undefined], 0],
    [beside(photo), beside(null), [photo], 0],
    [beside([]), 'Oi', [undefined], 0],
    [beside(photo), 'Oi', [photo], 0],
    [beside(photo), null, [photo], 0],
  ]

  for (const [first, then, cards, sent] of cases) {
    let now = first
    const { asked, mac } = await send(
      () => now,
      (hold, { id }) => {
        now = then
        hold.accept(id)
      },
    )

    assert.deepEqual(
      asked.map(({ files }) => files),
      cards,
    )
    assert.equal(mac.sent.length, sent)
  }
})

test('Live asks the same way: by name, again when it changed, and never in doubt', async () => {
  const ask = async (reads: MessageRead[], byCursor: boolean) => {
    const asked: unknown[] = []
    const window = { appPid: 1, windowId: 2 } as never
    const held = await askShowing(
      { kind: 'send', what: 'message', to: 'Bia' },
      () =>
        readShown(
          {
            checkCapture: () => ({ kind: 'allowed', surface: window }) as never,
            readMessage: async () => reads.shift() ?? null,
          },
          {} as never,
          window,
          { byCursor },
          new AbortController().signal,
        ),
      async ({ files }) => {
        asked.push(files)

        return { grant: 1 }
      },
    )

    return [held, asked]
  }
  const photo = beside(['praia.jpg'])
  const none = beside([])

  for (const sure of [true, false]) {
    assert.deepEqual(await ask([photo, photo], sure), [{ grant: 1 }, [['praia.jpg']]])
    assert.deepEqual(await ask([none, none], sure), [{ grant: 1 }, [undefined]])
    assert.deepEqual(await ask([none, photo, photo], sure), [
      { grant: 1 },
      [undefined, ['praia.jpg']],
    ])
    assert.deepEqual(await ask([beside(null)], sure), ['partial', []])
    assert.deepEqual(await ask([photo], sure), ['changed', [['praia.jpg']]])
  }
})

test('when it is no longer sure after the yes, with the same mark, nothing goes', async () => {
  const sure = beside([], 'Oi', 'same')
  const unsure = beside(null, 'Oi', 'same')
  let now: MessageRead = sure
  const { asked, mac, report } = await send(
    () => now,
    (hold, { id }) => {
      now = unsure
      hold.accept(id)
    },
  )

  assert.equal(asked.length, 1)
  assert.equal(mac.sent.length, 0)
  assert.equal(report?.steps.at(-1)?.reason, 'locked')
  const reads = [messageShown('Oi'), { ...messageShown('Oi'), partial: true as const }]
  const held = await askShowing(
    { kind: 'send', what: 'message', to: 'Bia' },
    async () => reads.shift()!,
    async () => ({ grant: 1 }),
  )

  assert.equal(held, 'partial')
})

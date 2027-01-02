// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A message typed on a page in one call and sent in a later one: its question shows what the field
// holds, and its yes is for that alone.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { fakeMac, fakeSession } from './fake-mac.ts'
import { textFingerprint } from './step-draft.ts'
import { readWorkSteps } from './work-step.ts'

import type { Hold } from './hold.ts'

const SAY = { action: 'type', role: 'AXTextArea', label: 'Message', text: 'Oi da IA' }
const SEND = {
  action: 'click',
  role: 'AXButton',
  label: 'Send',
  ends: 'send',
  what: 'message',
  to: 'Bia',
}

async function chat(tab: string | undefined = 'helper:1:1', oneTurn = true) {
  const mac = fakeMac()
  const window = mac.windows.Safari!
  const asked: Hold[] = []

  mac.front = 'Safari'
  window.title = 'Bia - Chat'
  window.tab = tab
  window.controls = [
    { role: 'AXTextArea', label: 'Message' },
    { role: 'AXTextField', label: 'Subject' },
    {
      role: 'AXButton',
      label: 'Send',
      press: (now) => {
        now.sent.push('message:' + window.controls[0]!.value)
        window.controls[0]!.value = ''
        window.controls.push({ role: 'AXStaticText', label: 'Delivered' })
      },
    },
  ]
  mac.message = () => window.controls[0]!.value ?? ''
  mac.checkDraft = ({ text }) => text === textFingerprint(window.controls[0]!.value ?? '')
  const session = await fakeSession(mac, { bar: false })
  let meanwhile: (() => void) | undefined

  session.hold.subscribe((now) => {
    if (!now) return
    asked.push(now)
    session.hold.shown(now.id, now.check)
    meanwhile?.()
    meanwhile = undefined
    session.hold.accept(now.id)
  })

  return {
    mac,
    window,
    messages: () => asked.map(({ message }) => message),
    whileAsked(then: () => void) {
      meanwhile = then
    },
    async run(...steps: object[]) {
      const id = randomUUID()

      session.steps.start(
        session.controller.grant()!,
        oneTurn ? 'turn' : id,
        id,
        readWorkSteps(steps)!,
      )

      return session.steps.wait(id, 15_000)
    },
  }
}

for (const tab of ['helper:1:1', undefined])
  test(`the question shows the text and it goes once, with ${tab ? 'a' : 'no'} number for the tab`, async () => {
    const { mac, messages, run } = await chat(tab)

    await run()
    await run(SAY)
    assert.equal((await run(SEND))?.status, 'done')
    assert.deepEqual(messages(), ['Oi da IA'])
    assert.deepEqual(mac.sent, ['message:Oi da IA'])
  })

test('the first text of a page nobody had read yet is shown too', async () => {
  const { mac, messages, run } = await chat()

  await run(SAY)
  await run(SEND)
  assert.deepEqual(messages(), ['Oi da IA'])
  assert.deepEqual(mac.sent, ['message:Oi da IA'])
})

test('a text changed while it was asked is asked about again', async () => {
  const { mac, window, messages, whileAsked, run } = await chat()

  await run()
  await run(SAY)
  window.controls.push({ role: 'AXStaticText', label: 'Oi da IA', inside: 0 })
  await run()
  whileAsked(() => {
    window.controls[0]!.value = 'Texto da pessoa'
    // Safari has the text in the field as one more thing to read.
    window.controls[3]!.label = 'Texto da pessoa'
  })
  await run(SEND)
  assert.deepEqual(messages(), ['Oi da IA', 'Texto da pessoa'])
  assert.deepEqual(mac.sent, ['message:Texto da pessoa'])
})

const SAFARI = { action: 'open_app', app: 'Safari' }
const NOTES = { action: 'open_app', app: 'Notes' }
const NOTE = { action: 'type', role: 'AXTextArea', label: 'Note', text: 'Lembrete' }
const SUBJECT = { action: 'type', role: 'AXTextField', label: 'Subject', text: 'Hoje' }

for (const oneTurn of [true, false])
  for (const [what, calls] of [
    [
      'another app in between',
      [
        [SAFARI, SAY, NOTES],
        [SAFARI, SEND],
      ],
    ],
    ['another app in between, one step at a time', [[SAY], [NOTES], [SAFARI], [SEND]]],
    ['another text before, in the same call', [[SAY], [NOTES, NOTE, SAFARI, SEND]]],
    ['another field after it, in the same call', [[SAY, SUBJECT, SEND]]],
  ] as const)
    test(`the text is shown and asked about again with ${what}, ${oneTurn ? 'one turn' : 'a turn each'}`, async () => {
      const { mac, window, messages, whileAsked, run } = await chat(undefined, oneTurn)

      mac.windows.Notes!.controls = [{ role: 'AXTextArea', label: 'Note' }]
      await run()
      whileAsked(() => {
        window.controls[0]!.value = 'Texto da pessoa'
      })
      for (const steps of calls) await run(...steps)
      assert.deepEqual(messages(), ['Oi da IA', 'Texto da pessoa'])
      assert.deepEqual(mac.sent, ['message:Texto da pessoa'])
    })

test('a message the person writes after one that went is theirs, and can go', async () => {
  const { mac, window, run } = await chat(undefined, false)

  await run()
  await run(SAY)
  await run(SEND)
  window.controls[0]!.value = 'Outra da pessoa'
  await run()
  assert.equal((await run(SEND))?.status, 'done')
  assert.deepEqual(mac.sent, ['message:Oi da IA', 'message:Outra da pessoa'])
})

test('a page that changes around the text while it was asked sends nothing', async () => {
  for (const change of ['another field', 'a notice'] as const) {
    const { mac, window, messages, whileAsked, run } = await chat()

    await run()
    await run(SAY)
    whileAsked(() => {
      window.controls[0]!.value = 'Texto da pessoa'
      if (change === 'a notice') window.controls.push({ role: 'AXStaticText', label: 'Carla' })
      else window.controls.push({ role: 'AXStaticText', label: 'Carla', inside: 1 })
    })
    await run(SEND)
    assert.deepEqual([messages(), mac.sent], [['Oi da IA'], []], change)
  }
})

test('another field written after the message does not take its place in the question', async () => {
  const { messages, run } = await chat()

  await run()
  await run(SAY)
  await run({ action: 'type', role: 'AXTextField', label: 'Subject', text: 'Hoje' })
  await run(SEND)
  assert.deepEqual(messages(), ['Oi da IA'])
})

for (const [what, change] of [
  ['a twin tab', { tab: 'helper:2:1' }],
  ['another site', { site: 'https://other.test' }],
] as const)
  test(`nothing goes from ${what}`, async () => {
    const { mac, window, messages, run } = await chat()

    await run()
    await run(SAY)
    Object.assign(window, change)
    await run()
    await run(SEND)
    assert.deepEqual(messages(), [])
    assert.deepEqual(mac.sent, [])
  })

test('a text that can not be read back does not go without being shown', async () => {
  const { mac, window, messages, run } = await chat()

  await run()
  await run(SAY)
  window.controls.push({ role: 'AXTextArea', label: 'Message' })
  await run()
  await run(SEND)
  assert.deepEqual(messages(), [])
  assert.deepEqual(mac.sent, [])
})

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A message typed on a page in a box that does not say it is for one: what it holds is read before
// it goes. Shown when it is the only text written for it, and left to the person when in doubt.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { fakeMac, fakeSession } from './fake-mac.ts'
import { bodyAfter } from './page-message.ts'
import { readWorkSteps } from './work-step.ts'

const PHOTO = '\ufffc'
const type = (label: string, text: string) => ({ action: 'type', role: 'AXTextField', label, text })
const LINE = type('Escreva para Bia', 'Chego cedo')
const SUBJECT = type('Assunto', 'Hoje')
const SEND = {
  action: 'click',
  role: 'AXButton',
  label: 'Mandar',
  ends: 'send',
  what: 'message',
  to: 'Bia',
}

/** `reads`: what the helper reads in the field asked for, or in the one with the cursor. */
async function chat(reads: (text: string) => string | null = (text) => text) {
  const mac = fakeMac()
  const window = mac.windows.Safari!
  const asked: (string | null | undefined)[] = []
  let meanwhile: (() => void) | undefined
  let read = reads

  mac.front = 'Safari'
  window.title = 'Bia - Chat'
  window.tab = 'helper:1:1'
  window.controls = [
    { role: 'AXTextField', label: 'Escreva para Bia' },
    { role: 'AXTextField', label: 'Assunto' },
    {
      role: 'AXButton',
      label: 'Mandar',
      press: (now) => {
        now.sent.push(
          window.controls
            .slice(0, 2)
            .map(({ value = '' }) => value)
            .join('|'),
        )
        window.controls.push({ role: 'AXStaticText', label: 'Entregue' })
      },
    },
  ]
  let cursor = 0

  mac.message = ({ draft }) =>
    read(window.controls[draft ? (draft.bounds.y - 10) / 30 : cursor]?.value ?? '')
  const { hold, steps, controller } = await fakeSession(mac, { bar: false })

  hold.subscribe((now) => {
    if (!now) return
    asked.push(now.message)
    hold.shown(now.id, now.check)
    meanwhile?.()
    meanwhile = undefined
    hold.accept(now.id)
  })

  return {
    mac,
    window,
    asked,
    whileAsked(then: () => void) {
      meanwhile = then
    },
    reads(now: typeof reads) {
      read = now
    },
    async run(...list: { label: string }[]) {
      const id = randomUUID()
      const last = list.findLast((step) => 'text' in step)

      if (last) cursor = window.controls.findIndex(({ label }) => label === last.label)
      steps.start(controller.grant()!, 'turn', id, readWorkSteps(list)!)

      return (await steps.wait(id, 15_000))?.steps.at(-1)?.reason
    },
  }
}

/** In one call, and the send in a later one. */
const ways = (...texts: { label: string }[]) => [[[...texts, SEND]], [texts, [SEND]]]

test('the only text written is the message: the question shows it, and it goes once', async () => {
  for (const calls of ways(LINE)) {
    const { mac, asked, run } = await chat()

    for (const call of calls) await run(...call)
    assert.deepEqual([asked, mac.sent], [['Chego cedo'], ['Chego cedo|']], String(calls.length))
  }
})

test('with a photo in it, or when it can not be read, it is left to the person', async () => {
  for (const reads of [(text: string) => text + PHOTO, () => null])
    for (const calls of ways(LINE)) {
      const { mac, asked, run } = await chat(reads)
      let reason: string | undefined

      for (const call of calls) reason = await run(...call)
      assert.deepEqual([reason, asked, mac.sent], ['locked', [], []], String(calls.length))
    }
})

test('a photo put there, or a text changed, while it was asked about', async () => {
  for (const calls of ways(LINE)) {
    const photo = await chat()

    photo.whileAsked(() => photo.reads((text) => text + PHOTO))
    for (const call of calls) await photo.run(...call)
    assert.deepEqual([photo.asked, photo.mac.sent], [['Chego cedo'], []], String(calls.length))
    const text = await chat()

    text.whileAsked(() => {
      text.window.controls[0]!.value = 'Da pessoa'
    })
    for (const call of calls) await text.run(...call)
    assert.deepEqual(
      [text.asked, text.mac.sent],
      [['Chego cedo', 'Da pessoa'], ['Da pessoa|']],
      String(calls.length),
    )
  }
})

test('a subject written last, or alone, is never shown as the message', async () => {
  for (const texts of [[LINE, SUBJECT], [SUBJECT]]) {
    const { mac, asked, run } = await chat()

    await run(...texts, SEND)
    assert.deepEqual(asked, [undefined])
    assert.equal(mac.sent.length, 1)
    const photo = await chat((text) => text + PHOTO)

    assert.equal(await photo.run(...texts, SEND), 'locked')
    assert.deepEqual([photo.asked, photo.mac.sent], [[], []])
  }
})

test('a message the person wrote alone goes as before', async () => {
  const { mac, window, asked, run } = await chat()

  window.controls[0]!.value = 'Da pessoa'
  await run(SEND)
  assert.deepEqual([asked, mac.sent], [[undefined], ['Da pessoa|']])
})

test('what waits to be sent keeps the field and not its text', () => {
  const steps = readWorkSteps([LINE, type('Mensagem para Bia', 'Chego cedo')])!

  for (const step of steps) {
    const kept = bodyAfter(step, true)

    assert.ok(kept.body ?? kept.line)
    assert.ok(kept.mark)
    assert.ok(!JSON.stringify(kept).includes('Chego cedo'))
  }
})

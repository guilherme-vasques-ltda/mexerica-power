// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A text is where it was typed. What one request wrote in an app is not the text of a message in
// another app, where the person is by the next request. In its own app it still is.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { fakeMac, fakeSession } from './fake-mac.ts'
import { afterStep, hasDraft, inFront, newRequest, NO_DRAFTS } from './recipient.ts'
import { textFingerprint } from './step-draft.ts'
import { readWorkSteps } from './work-step.ts'

import type { FakeControl, FakeMac } from './fake-mac.ts'

const type = (role: string, label: string, text: string) => ({ action: 'type', role, label, text })
const click = (role: string, label: string) => ({ action: 'click', role, label })
const open = (app: string) => ({ action: 'open_app', app })
const FORM = [
  type('AXTextField', 'Seu nome', 'Duda'),
  click('AXRadioButton', 'quinta'),
  { ...click('AXButton', '10:30'), ends: 'send', what: 'form' },
]
const NOTE = { action: 'type', role: 'AXTextArea', text: 'manteiga' }
const MESSAGE = type('AXTextField', 'Message', 'Até já')
const DELIVER = click('AXButton', 'Deliver')
const TO = type('AXTextField', 'Para', 'ana@casa.test')
const BODY = type('AXTextArea', 'Mensagem', 'Pode ser na quinta')
/** The button as a model calls it when it takes what is written for a form. */
const SEND = { ...DELIVER, ends: 'send', what: 'form' }
const HELD = ['recipient_unknown', [], 0]

/** A Mac with a note, a conversation and, in Safari, the page of a form of one field or of `mail`. */
async function desk(mail = false) {
  const mac = fakeMac()
  const safari = mac.windows.Safari!
  const inside = 0
  const go = (app: keyof FakeMac['windows']) => (now: FakeMac) => {
    now.front = app
  }
  const changes = (now: FakeMac, label: string) =>
    now.windows.Safari!.controls.push({ role: 'AXStaticText', label, inside })
  const day: FakeControl = {
    role: 'AXRadioButton',
    label: 'quinta',
    on: false,
    inside,
    press: (now) => {
      now.windows.Safari!.controls.find(({ label }) => label === 'quinta')!.on = true
      changes(now, 'R$ 40')
    },
  }

  safari.tab = '100:0/helper:1:1'
  safari.title = 'Barbearia'
  safari.controls = [
    { role: 'AXWebArea', label: 'Barbearia' },
    { role: 'AXTextField', label: 'Seu nome', inside },
    day,
    {
      role: 'AXButton',
      label: '10:30',
      inside,
      press: (now) => {
        now.sent.push('form:' + (now.windows.Safari!.controls[1]!.value ?? ''))
        changes(now, 'Marcado')
      },
    },
    // A link of the page that opens the app of the conversation.
    { role: 'AXLink', label: 'Conversa', inside, press: go('Messenger') },
  ]
  if (mail)
    safari.controls = [
      { role: 'AXWebArea', label: 'Correio' },
      { role: 'AXTextField', label: 'Para', inside },
      { role: 'AXTextArea', label: 'Mensagem', inside },
      {
        role: 'AXButton',
        label: 'Deliver',
        inside,
        press: (now) => {
          now.sent.push('mail:' + (now.windows.Safari!.controls[2]!.value ?? ''))
        },
      },
    ]
  mac.windows.Notes!.controls.push({ role: 'AXLink', label: 'Site', press: go('Safari') })
  mac.windows.Messenger!.controls.push({ role: 'AXTextField', label: 'To' })
  mac.checkDraft = ({ text }) =>
    Object.values(mac.windows).some(({ controls }) =>
      controls.some(({ value }) => textFingerprint(value ?? '') === text),
    )
  mac.message = () => safari.controls[mail ? 2 : 1]!.value ?? ''
  const { steps, controller, hold } = await fakeSession(mac, { bar: false })
  let asked = 0

  hold.subscribe((now) => {
    if (!now) return
    asked++
    hold.shown(now.id, now.check)
    setTimeout(() => hold.accept(now.id), 5)
  })

  return {
    mac,
    /** One request of the person, with `app` in front by then: a turn of its own, unless `turn`. */
    async ask(app: keyof FakeMac['windows'] | null, list: object[], turn: string = randomUUID()) {
      const id = randomUUID()

      if (app) mac.front = app
      steps.start(controller.grant()!, turn, id, readWorkSteps(list)!)

      return [(await steps.wait(id, 20_000))?.steps.at(-1)?.reason, mac.sent, asked]
    },
  }
}

test('what one request wrote in an app does not hold back the form of the next, in another', async () => {
  const loose = await desk()

  await loose.ask('Notes', [NOTE])
  assert.deepEqual(await loose.ask('Safari', FORM), [undefined, ['form:Duda'], 1])

  const named = await desk()

  await named.ask('Safari', [open('Notes'), NOTE])
  // The person goes back to the browser, and asks for what is there.
  assert.deepEqual(await named.ask('Safari', FORM), [undefined, ['form:Duda'], 1])
})

test('a message written for one request still counts in its own app, however it is reached', async () => {
  const stay = await desk()

  await stay.ask('Messenger', [MESSAGE])
  assert.deepEqual(await stay.ask('Messenger', [DELIVER]), HELD)

  // Written with no app named, and the app named afterwards.
  const later = await desk()

  await later.ask('Messenger', [MESSAGE])
  assert.deepEqual(await later.ask('Safari', [open('Messenger'), DELIVER]), HELD)

  // Named, left for a request in another app, and come back to by the person.
  const back = await desk()

  await back.ask('Safari', [open('Messenger'), MESSAGE])
  await back.ask('Safari', [click('AXRadioButton', 'quinta')])
  assert.deepEqual(await back.ask('Messenger', [DELIVER]), HELD)

  // Reached by a step that names no app: only the window tells where the button is.
  const led = await desk()

  await led.ask('Messenger', [MESSAGE])
  await led.ask('Safari', [click('AXLink', 'Conversa')], 'led')
  assert.deepEqual(await led.ask(null, [DELIVER], 'led'), HELD)
})

test('a message written by the name of its app counts when a click leads back there', async () => {
  // In a page: who it is for and the text, the text alone, and with a request elsewhere between.
  for (const [written, between] of [
    [[TO, BODY], []],
    [[BODY], []],
    [[TO, BODY], [NOTE]],
  ]) {
    const page = await desk(true)

    await page.ask('Notes', [open('Safari'), ...written!])
    if (between!.length) await page.ask('Notes', between!)
    await page.ask('Notes', [click('AXLink', 'Site')], 'back')
    assert.deepEqual(await page.ask(null, [SEND], 'back'), HELD, JSON.stringify(written))
  }
  // In an app: the same two, by a button taken for that of a form and by Return.
  for (const written of [[type('AXTextField', 'To', 'Bia'), MESSAGE], [MESSAGE]])
    for (const send of [SEND, { action: 'keys', keys: 'return' }]) {
      const app = await desk()

      await app.ask('Safari', [open('Messenger'), ...written])
      await app.ask('Safari', [click('AXLink', 'Conversa')], 'back')
      assert.deepEqual(await app.ask(null, [send], 'back'), HELD, JSON.stringify([written, send]))
    }
})

test('text written with no app named, in an app the steps named before, is at that place', async () => {
  const page = await desk(true)

  await page.ask('Notes', [open('Safari'), { action: 'window_scroll', direction: 'down' }])
  await page.ask('Safari', [BODY])
  assert.deepEqual(await page.ask('Notes', [open('Safari'), SEND]), HELD)
})

test('a button of an app with no text of this work is pressed as with nothing written before', async () => {
  const fresh = await desk()
  const alone = await fresh.ask('Messenger', [DELIVER])
  const other = await desk()

  await other.ask('Notes', [NOTE])
  assert.deepEqual(await other.ask('Messenger', [DELIVER]), alone)
})

test('with the app of a text not known, the text counts everywhere, as before', async () => {
  const loose = await desk()

  loose.mac.windows.Notes!.bundle = ''
  await loose.ask('Notes', [NOTE])
  assert.deepEqual(await loose.ask('Safari', FORM), HELD)

  const named = await desk()

  named.mac.windows.Notes!.bundle = ''
  await named.ask('Safari', [open('Notes'), NOTE])
  assert.deepEqual(await named.ask('Safari', FORM), HELD)
})

test('a step that is not typing may lead to another app: what was left in one counts again', () => {
  const [note, move] = readWorkSteps([MESSAGE, click('AXLink', 'Conversa')])!
  const left = newRequest(afterStep(inFront(NO_DRAFTS, 'test.messenger'), note!))
  const elsewhere = inFront(left, 'com.apple.Safari')
  const led = afterStep(elsewhere, move!)

  assert.deepEqual(
    [elsewhere, led, inFront(led, 'com.apple.Safari'), inFront(led, 'test.messenger')].map(
      hasDraft,
    ),
    [false, true, false, true],
  )
})

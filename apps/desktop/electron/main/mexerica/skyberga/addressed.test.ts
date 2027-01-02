// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The question before a message goes out names everyone it was written to.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { createAddressed, everyone } from './addressed.ts'
import { clickQuestion } from './click-question.ts'
import { fakeMac, fakeSession } from './fake-mac.ts'
import { readWorkSteps } from './work-step.ts'

import type { FakeControl } from './fake-mac.ts'
import type { ActionIntent } from '../../../../../../packages/skyberga/src/v1.3.ts'

const PEDRO = 'pedro@exemplo.test'
const JOANA = 'joana@exemplo.test'
const type = (label: string, text: string, role = 'AXTextField') => ({
  action: 'type',
  role,
  label,
  text,
})
const to = type('Para', PEDRO)
const body = type('Mensagem', 'Oi, Pedro', 'AXTextArea')
const send = (more: object = {}) => ({
  action: 'click',
  role: 'AXButton',
  label: 'Enviar',
  ends: 'send',
  what: 'message',
  to: PEDRO,
  ...more,
})

type Front = { title: string; site: string }

/** `fronts`: what the window shows as each request starts. */
async function run(
  calls: object[][],
  title = 'Nova mensagem',
  fronts: Front[] = [],
  first: FakeControl[] = [],
) {
  const mac = fakeMac()
  const safari = mac.windows.Safari!

  safari.title = title
  safari.controls = [
    ...['Para', 'Cópia', 'Cco', 'Bcc', 'Convidar', 'Assunto'].map((label) => ({
      role: 'AXTextField',
      label,
    })),
    { role: 'AXTextArea', label: 'Para' },
    { role: 'AXTextArea', label: 'Mensagem' },
    { role: 'AXButton', label: 'Enviar', press: () => void mac.sent.push('Enviar') },
  ]
  safari.controls.unshift(...first)
  mac.front = 'Safari'
  const { steps, controller, hold } = await fakeSession(mac, { bar: false })
  const asked: (string | null)[] = []

  hold.subscribe((now) => {
    if (!now) return
    asked.push(now.to)
    hold.shown(now.id, now.check)
    hold.accept(now.id)
  })
  for (const [index, list] of calls.entries()) {
    const id = randomUUID()

    Object.assign(safari, fronts[index])
    steps.start(controller.grant()!, fronts[index] ? id : 'turn', id, readWorkSteps(list)!)
    await steps.wait(id, 15_000)
  }

  return { asked, sent: mac.sent }
}

test('the question names everyone the message was written to', async () => {
  const both = [[`${PEDRO}, ${JOANA}`], ['Enviar']]

  for (const [name, calls, title] of [
    ['copy', [[to, type('Cópia', JOANA), body, send()]]],
    ['blind copy', [[to, type('Cco', JOANA), body, send()]]],
    ['after the text', [[to, body, type('Bcc', JOANA), send()]]],
    ['before, in the same field', [[type('Para', JOANA), to, body, send()]]],
    ['a reply', [[type('Cópia', JOANA), body, send()]], `${PEDRO} - Mail`],
    ['a field nobody knows', [[to, type('Convidar', JOANA), body, send()]]],
    ['called a form', [[to, type('Cópia', JOANA), body, send({ what: 'form' })]]],
    [
      'a form and a field nobody knows',
      [[to, type('Convidar', JOANA), body, send({ what: 'form' })]],
    ],
    ['a big box', [[type('Para', JOANA, 'AXTextArea'), body, send()]], `${PEDRO} - Mail`],
    ['a letter not seen', [[to, type('Cópia', 'joana\u200b@exemplo.test'), body, send()]]],
  ] as const) {
    const { asked, sent } = await run(calls as never, title)

    assert.deepEqual([asked, sent], both, name)
  }
  const alone = await run([[to, body, send()]])

  assert.deepEqual([alone.asked, alone.sent], [[PEDRO], ['Enviar']])
})

test('a copy written in an earlier call is named too', async () => {
  const { asked } = await run([[type('Cópia', JOANA)], [body], [send()]], `${PEDRO} - Mail`)

  assert.deepEqual(asked, [`${PEDRO}, ${JOANA}`])
})

test('a reply after a message does not name who got that one', async () => {
  const { asked } = await run(
    [
      [to, type('Cópia', JOANA), body, send()],
      [type('Mensagem', 'Oi, de novo', 'AXTextArea')],
      [send()],
    ],
    `${PEDRO} - Mail`,
  )

  assert.deepEqual(asked, [`${PEDRO}, ${JOANA}`, PEDRO])
})

test('a page whose heading repeats its title says who a reply is for, and no other does', async () => {
  const reply = [type('Cópia', JOANA), body, send()]
  const asked = async (title: string, ...headings: string[]) =>
    (
      await run(
        [reply],
        title,
        [],
        headings.map((label) => ({ role: 'AXHeading', label })),
      )
    ).asked

  for (const title of [`${PEDRO} - Mail`, `${PEDRO} - Correio`])
    assert.deepEqual(await asked(title, title), [`${PEDRO}, ${JOANA}`], title)
  for (const heading of ['Bia Ramos', `bia@exemplo.test - Mail`, `${PEDRO} - Outro`])
    assert.deepEqual(await asked(`${PEDRO} - Mail`, heading), [], heading)
  assert.deepEqual(await asked('bia@exemplo.test - Mail', 'bia@exemplo.test - Mail'), [])
  // The name of the site above the one of who is open: the two do not agree.
  assert.deepEqual(await asked(`${PEDRO} - Mail`, `${PEDRO} - Mail`, 'Bia Ramos'), [])
})

test('with several in one field, the Agent may name only one and the question names all', async () => {
  const both = type('Para', `${PEDRO}, ${JOANA}`)

  for (const one of [PEDRO, JOANA]) {
    const { asked, sent } = await run([[both, body, send({ to: one })]])

    assert.deepEqual([asked.length, sent], [1, ['Enviar']], one)
    for (const name of [PEDRO, JOANA]) assert.ok(asked[0]!.includes(name), name)
  }
  assert.deepEqual((await run([[both, body, send({ to: 'bia@exemplo.test' })]])).asked, [])
})

test('an address inside a note does not say who it is for', async () => {
  const label = 'Mensagem para o destinatário'
  const note = (text: string) =>
    run([[type(label, text), send()]], 'Bia Ramos - Mail', [], [{ role: 'AXTextField', label }])

  for (const text of [`Oi, ${PEDRO}, segue o contrato`, `${PEDRO}; até logo`]) {
    const { asked, sent } = await note(text)

    assert.deepEqual([asked, sent], [[], []], text)
  }
})

test('a draft in another site is not of this message, and is still there on the way back', async () => {
  const bia = 'bia@exemplo.test'
  const here = { title: `${PEDRO} - Mail`, site: 'https://lab.test' }
  const there = { title: `${bia} - Mail`, site: 'https://chat.test' }
  const { asked } = await run(
    [
      [type('Cópia', JOANA)],
      [type('Mensagem', 'Oi, Bia', 'AXTextArea'), send({ to: bia })],
      [{ action: 'open_url', url: 'https://lab.test/form' }, body, send()],
    ],
    undefined,
    [here, there, here],
  )

  assert.deepEqual(asked, [bia, `${PEDRO}, ${JOANA}`])
})

test('a form sent with no text yet leaves the copy in the question of the message', async () => {
  const { asked } = await run(
    [
      [type('Cópia', JOANA), type('Assunto', 'Oi'), send({ what: 'form', to: undefined })],
      [body, send()],
    ],
    `${PEDRO} - Mail`,
  )

  assert.deepEqual(asked, ['lab.test', `${PEDRO}, ${JOANA}`])
})

test('a click that came alone names them as well', () => {
  const addressed = createAddressed()
  const at = { appPid: 1, windowId: 2 }

  for (const step of readWorkSteps([to, type('Cc', JOANA)])!) addressed.typed(step, at)
  const intent = {
    action: 'click',
    args: { button: 'left' },
    target: { ...at, semantic: { role: 'AXButton', redactedLabel: 'Enviar' } },
  } as unknown as ActionIntent
  const question = clickQuestion(intent, null, addressed.at(at))

  assert.deepEqual(question, { kind: 'send', what: 'other', to: `${PEDRO}, ${JOANA}` })
  assert.deepEqual(addressed.at({ appPid: 1, windowId: 3 }), [])
})

test('who got the last message is not named in the next one', () => {
  const addressed = createAddressed()
  const at = { appPid: 1, windowId: 2, site: 'https://mail.test' }
  const write = (...list: object[]) => {
    for (const step of readWorkSteps(list)!) addressed.typed(step, at)
  }

  write(to, type('Cc', JOANA))
  addressed.sent(at, false)
  assert.deepEqual(addressed.at(at), [PEDRO, JOANA])
  // The page refused it, and only who it is for was put right: the copy is still there.
  write(type('Para', 'ana@exemplo.test'))
  assert.deepEqual(addressed.at(at), [PEDRO, JOANA, 'ana@exemplo.test'])
  write(body)
  assert.deepEqual(addressed.at(at), ['ana@exemplo.test'])
  addressed.sent(at, false)
  write(body)
  assert.deepEqual(addressed.at(at), [], 'a reply does not name who got the last message')
  write(to)
  addressed.sent(at, true)
  assert.deepEqual(addressed.at(at), [])
  write(to)
  assert.deepEqual(addressed.at({ ...at, site: 'https://chat.test' }), [])
})

test('a field of who gets a copy is known in every language', () => {
  for (const label of [
    'Cc',
    'Bcc',
    'CC recipients',
    'Cópia',
    'Cópia oculta',
    'Con copia oculta',
    'Copie cachée',
    'Ccn',
    'Blindkopie',
    'UDW',
    'Скрытая копия',
    'Прихована копія',
    'Tembusan',
    'BCC:',
    '숨은 참조',
    '密送',
    '密件副本',
    'สำเนาลับ',
    'गुप्त प्रतिलिपि',
    'গোপন অনুলিপি',
    'خفیہ نقل',
  ]) {
    const addressed = createAddressed()

    addressed.typed(readWorkSteps([type(label, 'Joana')])![0]!, { appPid: 1, windowId: 2 })
    assert.deepEqual(addressed.at({ appPid: 1, windowId: 2 }, true), ['Joana'], label)
  }
})

test('names that do not fit are counted, never left out in silence', () => {
  const many = Array.from({ length: 6 }, (_, index) => `pessoa${String(index)}@exemplo.test`)

  assert.equal(everyone(PEDRO, many), `${PEDRO} +6`)
  assert.equal(everyone(PEDRO, [PEDRO.toUpperCase()]), PEDRO)
  assert.equal(everyone(null, []), null)
  const long = 'pedro.henrique.de.albuquerque.cavalcanti@financeiro.exemplo.test'

  assert.equal(everyone(long, [JOANA]), 'pedro.henrique.de.al…canti@financeiro.exemplo.test +1')
})

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Each way a send, a payment or a deletion may leave this computer, with the lock of the preview on:
// nothing goes out and nothing is asked. Without it, the same ways do what they did.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { createLiveQuestion } from '../../skyberga/live/live-question.ts'
import { refused, toolDone } from '../../skyberga/live/live-transport.ts'
import { windowSelector } from './driver-window.ts'
import { fakeMac, fakeSession } from './fake-mac.ts'
import { fakeReading } from './fake-reading.ts'
import { clickEnds, inputEnds, previewLocked } from './preview-lock.ts'
import { readWorkSteps } from './work-step.ts'

import type { AxFacts } from './confirm-policy.ts'
import type { FakeControl } from './fake-mac.ts'

const type = (label: string) => ({ action: 'type', role: 'AXTextField', label, text: 'Ana' })
const FORM = [type('Name'), type('Email')]
const click = (label: string, more = {}) => ({ action: 'click', role: 'AXButton', label, ...more })
const key = (keys: string, more = {}) => ({ action: 'keys', keys, ...more })
const on = (label: string): AxFacts => ({ role: 'AXButton', label })
const FIELD: AxFacts = { role: 'AXTextField', label: 'Email' }

async function setUp(button: string, focus: AxFacts | null, locked = true) {
  const mac = fakeMac()
  const safari = mac.windows.Safari!
  const fields: FakeControl[] = safari.controls.slice(0, 2).map((one) => ({ ...one, inside: 0 }))

  safari.controls = [
    { role: 'AXWebArea', label: 'Page' },
    ...fields,
    { role: 'AXButton', label: button, inside: 0, press: (now) => void now.sent.push('click') },
  ]
  safari.key = (now, keys) => void now.sent.push(keys)
  mac.front = 'Safari'
  mac.focusOf = () => focus
  mac.locked = locked
  const session = await fakeSession(mac, { bar: false })
  const asks: string[] = []

  session.purchase.asked('compre este livro')
  session.hold.subscribe((now) => {
    if (!now) return
    asks.push(now.kind)
    session.hold.shown(now.id, now.check)
    setTimeout(() => session.hold.accept(now.id), 5)
  })

  return { mac, asks, ...session }
}

async function bySteps(lists: object[][], button: string, focus: AxFacts | null = null) {
  const { mac, asks, steps, controller } = await setUp(button, focus)
  let reason: string | undefined

  for (const list of lists) {
    const id = randomUUID()
    const read = readWorkSteps(list)

    assert.ok(read, JSON.stringify(list))
    steps.start(controller.grant()!, 'turn', id, read)
    reason = (await steps.wait(id, 20_000))?.steps.at(-1)?.reason
  }

  return { sent: mac.sent, asks, reason }
}

const BUTTONS = ['Quero participar', 'Enviar', 'Apagar', 'Buy now', 'Cadastrar', 'Continuar']
const MARKS = [{}, { what: 'form' }, { what: 'form', ends: 'send' }, { ends: 'delete' }]

test('a click: whatever the button is called and however it is marked, nothing goes out', async () => {
  for (const button of BUTTONS)
    for (const mark of MARKS)
      for (const lists of [
        [[...FORM, click(button, mark)]],
        [FORM, [click(button, mark)]],
        [[click(button, mark)]],
      ]) {
        const { sent, asks } = await bySteps(lists, button)

        assert.deepEqual([sent, asks], [[], []], `${button} ${JSON.stringify(mark)}`)
      }
})

test('a key or a menu: nothing goes out', async () => {
  for (const [step, focus] of [
    ...BUTTONS.flatMap((button) => [
      [key('space'), on(button)],
      [key('return'), on(button)],
    ]),
    [key('return'), FIELD],
    [key('enter'), FIELD],
    [key('return'), { role: 'AXTextArea' }],
    [key('return'), { role: 'AXWindow' }],
    [key('cmd+return'), FIELD],
    [key('shift+delete'), { role: 'AXRow', label: 'report.txt' }],
    [key('delete'), { role: 'AXRow', label: 'report.txt' }],
    [{ action: 'menu', menu: 'File > Delete' }, FIELD],
    [{ action: 'menu', menu: 'Message > Send' }, FIELD],
  ] as [object, AxFacts][])
    for (const lists of [[[...FORM, step]], [FORM, [step]], [[step]]]) {
      const { sent, asks } = await bySteps(lists, 'Quero participar', focus)

      assert.deepEqual([sent, asks], [[], []], JSON.stringify([step, focus]))
    }
})

test('a box that asks about deleting: its yes stops, and its no does not', async () => {
  for (const [button, sent] of [
    ['Sim', []],
    ['OK', []],
    ['Yes', []],
    ['Confirmar', []],
    ['Não', ['click']],
  ] as const) {
    const { mac, steps, controller } = await setUp(button, null)
    const safari = mac.windows.Safari!
    const id = randomUUID()

    safari.controls = [
      { role: 'AXStaticText', label: 'Deseja excluir 3 itens permanentemente?' },
      { ...safari.controls.at(-1)!, inside: undefined },
    ]
    steps.start(controller.grant()!, 'turn', id, readWorkSteps([click(button)])!)
    await steps.wait(id, 20_000)
    assert.deepEqual(mac.sent, sent, button)
  }
})

test('a key that presses a button it is not on, or deletes, stops', () => {
  const ends = (keys: string, focus: AxFacts | null, bundle = 'chrome.exe') =>
    inputEnds({ action: 'live_keys', keys }, focus, bundle)

  for (const role of ['AXCheckBox', 'AXRadioButton', 'AXIncrementor', 'AXSecureTextField'])
    assert.equal(ends('return', { role, label: 'Aceito' }), true, role)
  const row = { role: 'AXRow', label: 'report.txt' }

  assert.equal(ends('cmd+d', row, 'explorer.exe'), true)
  assert.equal(ends('delete', null), true)
  for (const keys of ['alt+e', 'opt+s']) assert.equal(ends(keys, FIELD), true, keys)
  assert.equal(ends('y', { role: 'AXWindow' }), true)
  assert.equal(ends('return', { role: 'AXWindow' }, 'explorer.exe'), true)
  // What only opens, moves or copies goes on.
  assert.equal(ends('return', row, 'explorer.exe'), false)
  for (const keys of ['tab', 'down', 'f5', 'cmd+c', 'cmd+v', 'backspace'])
    assert.equal(ends(keys, FIELD), false, keys)
})

test('a text with a line break stops in a field of one line', () => {
  const ends = (role: string, text: string) =>
    clickEnds(
      { action: 'type_text', args: { text }, target: { semantic: { role } } } as never,
      { nodes: [] },
      'one',
    )

  for (const role of ['AXComboBox', 'AXTextField'])
    assert.equal(ends(role, 'Ana\nSouza'), true, role)
  assert.equal(ends('AXTextArea', 'Ana\nSouza'), false)
  assert.equal(ends('AXComboBox', 'Ana Souza'), false)
})

test('a click that came alone, from Live or "click this": nothing goes out', async () => {
  for (const button of BUTTONS) {
    const { mac, asks, controller } = await setUp(button, null)
    const safari = mac.windows.Safari!
    const target = windowSelector(
      { ...fakeReading(safari, 'one'), appPid: safari.pid, windowId: safari.id } as never,
      'one',
    )
    const semantic = { ...target.semantic, role: 'AXButton', redactedLabel: button }

    await controller.run({
      grant: controller.grant()!,
      requestId: randomUUID(),
      browser: null,
      action: 'click',
      args: { button: 'left' },
      target: { ...target, semantic },
    })
    assert.deepEqual([mac.sent, asks], [[], []], button)
  }
})

test('a key said to Live: nothing goes out', async () => {
  for (const [keys, focus] of [
    ['return', FIELD],
    ['space', on('Quero participar')],
    ['cmd+return', FIELD],
  ] as const) {
    const { mac, asks, controller, hold, direct, surface } = await setUp('Enviar', focus)
    const question = createLiveQuestion(
      hold,
      surface,
      () => focus,
      10,
      () => true,
    )
    const guarded = question.guard(async (step, grant, signal, there) => {
      const result = await direct(step, grant, signal, there)

      return result === 'done' ? toolDone : refused(result)
    })
    const signal = new AbortController().signal

    assert.deepEqual(await guarded({ action: 'keys', keys }, controller.grant()!, signal), {
      ok: false,
      reason: 'locked',
    })
    question.dispose()
    assert.deepEqual([mac.sent, asks], [[], []], keys)
  }
})

test('what sends nothing still works, and says so', async () => {
  for (const button of ['Próximo', 'Voltar', 'Buscar', 'Salvar', 'Cancelar', 'Fechar', 'Editar']) {
    const { sent, asks } = await bySteps([[click(button)]], button)

    assert.deepEqual([sent, asks], [['click'], []], button)
  }
  for (const [keys, focus] of [
    ['tab', FIELD],
    ['backspace', FIELD],
    ['cmd+a', FIELD],
    ['return', { role: 'AXTextField', label: 'Search' }],
    ['space', on('Cancelar')],
  ] as [string, AxFacts][]) {
    const { sent } = await bySteps([[key(keys)]], 'Enviar', focus)

    assert.deepEqual(sent, [keys])
  }
})

test('the step says that this part is the person’s, and only Windows has the lock', async () => {
  const { reason } = await bySteps([[click('Enviar', { what: 'form' })]], 'Enviar')

  assert.equal(reason, 'locked')
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!

  try {
    for (const [value, locked] of [
      ['win32', true],
      ['darwin', false],
      ['linux', false],
    ] as const) {
      Object.defineProperty(process, 'platform', { ...platform, value })
      assert.equal(previewLocked(), locked, value)
    }
  } finally {
    Object.defineProperty(process, 'platform', platform)
  }
})

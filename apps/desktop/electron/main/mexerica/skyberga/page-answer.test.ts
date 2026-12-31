// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { jumpClock } from '../../../../test-fixtures/clock/jump-clock.ts'
import { fakeMac, fakeSession } from './fake-mac.ts'
import { pageAnswered } from './page-answer.ts'
import { readWorkSteps } from './work-step.ts'

import type { FakeMac } from './fake-mac.ts'

jumpClock()

const window = { appPid: 1, windowId: 2, identity: 'one', site: 'https://lab.test' }
const page = (labels: string[], change: object = {}) => ({
  window,
  tab: '1:0/helper:1:1',
  page: true,
  pageTexts: labels,
  ...change,
})
const before = page(['Inscrição na oficina', 'Nome completo', 'Quero participar'])
const typed = ['Ana Lima', 'ana@lab.test']
const answered = (labels: string[], change?: object) =>
  pageAnswered(before, page(labels, change), typed)

test('new words of confirmation are the page responding', () => {
  for (const text of [
    'Inscrição recebida',
    'Obrigado! Até a oficina.',
    'Seu pedido foi enviado',
    'Chamado aberto',
    'Enviado com sucesso',
    'Thank you for your order',
    'Your application has been submitted',
    'Solicitud recibida',
    'Formulaire envoyé',
    'Merci !',
    'Richiesta inviata',
    'Anmeldung bestätigt',
  ])
    assert.equal(answered([text]), true, text)
})

test('an error, a doubt, a sign-in, a loose word or an echo is never the page responding', () => {
  for (const texts of [
    [],
    ['Received'],
    ['Pedidos recebidos'],
    ['Internal Server Error'],
    ['Safari Can’t Connect to the Server'],
    ['O Safari não conseguiu abrir a página'],
    ['Entre na sua conta', 'Continuar'],
    ['Inscrição não enviada'],
    ['Your order was not submitted'],
    ['Thank you for your patience', 'Something went wrong'],
    ['Obrigado', 'E-mail inválido'],
    ['Obrigado', 'Campo obrigatório'],
    ['Merci de vérifier votre adresse'],
    ['Pedido enviado?'],
    ['Formulario enviado', 'Intenta más tarde'],
    ['Pedido recebido de Ana Lima'],
    ['Inscrição na oficina', 'Nome completo', 'Quero participar'],
  ])
    assert.equal(answered(texts), false, texts.join(' | '))
})

test('another site, window or tab, or a page not read to its end, tells nothing', () => {
  const thanks = ['Inscrição recebida']

  assert.equal(answered(thanks), true)
  assert.equal(answered(thanks, { window: { ...window, site: 'https://other.test' } }), false)
  assert.equal(answered(thanks, { window: { ...window, windowId: 3 } }), false)
  assert.equal(answered(thanks, { tab: '1:0/helper:2:2' }), false)
  assert.equal(answered(thanks, { tab: undefined }), false)
  assert.equal(answered(thanks, { page: false }), false)
  assert.equal(answered(thanks, { pageTexts: undefined }), false)
  assert.equal(pageAnswered(page(thanks), page(thanks), typed), false)
})

/** The page comes first here. The menus of the browser alone fill what one report can show. */
const browser = () => [
  { role: 'AXWebArea', label: '' },
  ...Array.from({ length: 160 }, (_, at) => ({ role: 'AXMenuItem', label: `Menu ${at}` })),
]

test('the page that takes the place of the form is in the same tab, and another tab is not', () => {
  const thanks = ['Inscrição recebida']
  const loaded = (tab: string, was?: string[], now?: string[], bundleId?: string) =>
    pageAnswered(
      { ...before, tabNames: was, window: { ...window, bundleId } },
      page(thanks, { tab, tabNames: now, window: { ...window, bundleId } }),
      typed,
    )
  const [again, elsewhere] = ['1:0/helper:2:1', '1:0/helper:2:2']

  assert.equal(loaded(again), true, 'the same address')
  assert.equal(loaded('1:0/other:1:1'), false, 'numbers of two helpers')
  assert.equal(loaded(elsewhere, ['Chat', 'Form'], ['Chat', 'Thanks']), true, 'its name changed')
  assert.equal(loaded(elsewhere, ['Thanks', 'Form'], ['Thanks', 'Form']), false, 'another tab')
  assert.equal(loaded(elsewhere, ['Form'], ['Form', 'Thanks']), false, 'a new tab')
  assert.equal(loaded(elsewhere, [], [], 'com.apple.Safari'), true, 'the only tab')
  assert.equal(loaded(elsewhere, [], [], 'com.google.Chrome'), false, 'tabs nobody can see')
})

const form = [
  { action: 'open_url', url: 'https://lab.test/form' },
  { action: 'type', role: 'AXTextField', label: 'Name', text: 'Ana' },
  { action: 'type', role: 'AXTextField', label: 'Email', text: 'ana at lab' },
  { action: 'click', role: 'AXButton', label: 'Send form', what: 'form' },
]

test('the form goes out once and the bar says only what the page showed', async () => {
  const shows = (mac: FakeMac, ...labels: string[]) => {
    mac.windows.Safari!.controls = [
      ...browser(),
      ...labels.map((label) => ({ role: 'AXStaticText', label, inside: 0 })),
      { role: 'AXMenuItem', label: 'Reopen Last Closed Window?' },
    ]
  }
  const cases: [string, (mac: FakeMac) => void, string][] = [
    ['success', (mac) => shows(mac, 'Order received'), 'answered'],
    ['field error', (mac) => shows(mac, 'Thank you', 'Invalid email'), 'uncertain'],
    ['page that stands still', () => {}, 'uncertain'],
    ['network down', (mac) => shows(mac, 'You are not connected'), 'uncertain'],
  ]

  for (const [name, press, outcome] of cases) {
    const mac = fakeMac()

    const fields = mac.windows.Safari!.controls

    mac.windows.Safari!.tab = '1:0/helper:1:1'

    for (const control of fields) control.inside = 0
    mac.windows.Safari!.controls = [...browser().slice(0, 1), ...fields, ...browser().slice(1)]
    fields[2]!.press = (now) => {
      now.sent.push('form')
      now.windows.Safari!.tab = '1:0/helper:2:1'
      press(now)
    }
    const { controller, steps } = await fakeSession(mac)

    steps.start(controller.grant()!, 'turn', name, readWorkSteps(form)!)
    const report = await steps.wait(name, 60_000)
    const goals = steps.onBar(controller.grant()?.sessionId)?.goals

    assert.deepEqual(goals, [{ action: 'submit', outcome }], name)
    assert.equal(report?.steps.at(-1)?.answered, outcome === 'answered' ? true : undefined, name)
    assert.deepEqual(mac.sent, ['form'], name)
  }
})

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A key goes to whatever has the cursor. What it presses or ends says whether the person is asked:
// a form goes out only after a yes, and an event or a search needs none.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { readCall } from '../../skyberga/live/live-tools-schema.ts'
import { keyThatEnds } from './approve-step.ts'
import { fakeMac, fakeSession } from './fake-mac.ts'
import { endingOfButton, endingOfLabel } from './label-ending.ts'
import { readWorkSteps } from './work-step.ts'

import type { AxFacts } from './confirm-policy.ts'
import type { FakeControl } from './fake-mac.ts'

const type = (label: string, text = 'Ana') => ({ action: 'type', role: 'AXTextField', label, text })
const key = (keys: string, more = {}) => ({ action: 'keys', keys, ...more })

async function run(
  lists: object[][],
  focus: () => AxFacts,
  {
    yes = false,
    app = 'Safari',
    bundle = 'com.apple.Safari',
    more = [] as FakeControl[],
    sends = true,
    cut = false,
  } = {},
) {
  const mac = fakeMac()
  const safari = mac.windows.Safari!

  mac.windows = { [app]: { ...safari, app, bundle, ...(app !== 'Safari' && { site: undefined }) } }
  mac.windows[app]!.key = (now, keys) => {
    now.sent.push(keys)
    now.windows[app]!.controls.push({ role: 'AXStaticText', label: 'Changed' })
  }
  if (!sends) mac.windows[app]!.controls = safari.controls.filter(({ role }) => role !== 'AXButton')
  mac.windows[app]!.controls.push(...more)
  if (cut) mac.windows[app]!.cut = true
  mac.front = app
  mac.focusOf = focus
  const { steps, controller, hold } = await fakeSession(mac, { bar: false })
  const asks: unknown[] = []
  const names: unknown[] = []

  hold.subscribe((now) => {
    if (!now) return
    asks.push(now.kind)
    names.push(now.to)
    hold.shown(now.id, now.check)
    setTimeout(() => (yes ? hold.accept(now.id) : hold.cancel(now.id)), 5)
  })
  let reason: string | undefined

  for (const list of lists) {
    const id = randomUUID()

    steps.start(controller.grant()!, 'turn', id, readWorkSteps(list)!)
    reason = (await steps.wait(id, 20_000))?.steps.at(-1)?.reason
  }

  return { asks, names, pressed: mac.sent, reason }
}

test('with a form written, a key on any button asks before it goes out', async () => {
  for (const label of ['Reservar', 'Concluir', 'OK'])
    for (const keys of ['space', 'return'])
      for (const lists of [
        // A Return in the same list is told apart only once the text is there.
        ...(keys === 'space' ? [[[type('Name'), type('Email'), key(keys)]]] : []),
        [[type('Name'), type('Email')], [key(keys)]],
        [[type('Name')], [key(keys)]],
      ]) {
        const at = () => ({ role: 'AXButton', label })
        const more = [at()]
        const no = await run(lists, at, { more })

        assert.deepEqual([no.asks, no.pressed], [['send'], []], `${label} ${keys} ${no.reason}`)
        const yes = await run(lists, at, { yes: true, more })

        assert.deepEqual([yes.asks, yes.pressed], [['send'], [keys]], label)
      }
})

test('a key on a button asks nothing with no text written, or when it only goes back', async () => {
  for (const [lists, label] of [
    [[[key('space')]], 'Concluir'],
    [[[type('Name'), key('space')]], 'Cancelar'],
  ] as const) {
    const { asks, pressed } = await run(lists as never, () => ({ role: 'AXButton', label }))

    assert.deepEqual([asks, pressed], [[], ['space']], label)
  }
})

test('a key on a button that the reading does not show is left alone where a card may be asked', async () => {
  for (const label of ['Concluir', 'Assinar'])
    for (const where of [
      { more: [{ role: 'AXTextField', label: 'Card number' }] },
      { cut: true },
    ]) {
      const at = () => ({ role: 'AXButton', label })
      const { asks, pressed } = await run([[key('space')]], at, { ...where, yes: true })

      assert.deepEqual([asks, pressed], [[], []], `${label} ${JSON.stringify(where)}`)
    }
})

test('a Return in a calendar adds an event, and sends nothing', async () => {
  for (const mark of [{}, { ends: 'send', what: 'note' }, { ends: 'send', what: 'form' }])
    for (const lists of [
      [[type('Email', 'Lunch on Friday'), key('return', mark)]],
      [[type('Email', 'Lunch on Friday')], [key('return', mark)]],
    ]) {
      const { asks, pressed } = await run(lists, () => ({ role: 'AXTextField', label: 'Email' }), {
        app: 'Calendar',
        bundle: 'com.apple.iCal',
        sends: false,
      })

      assert.deepEqual([asks, pressed], [[], ['return']])
    }
})

test('a Return never invites anyone without a yes', async () => {
  const guests = { role: 'AXTextField', label: 'Email' }
  const sheet = { role: 'AXSheet', label: 'Send the invitation to Ana?' }

  for (const [app, bundle, at] of [
    ['Calendar', 'com.apple.iCal', guests],
    ['Calendar', 'com.apple.iCal', sheet],
    ['Notes', 'com.apple.Notes', sheet],
  ] as const)
    for (const mark of [{}, { ends: 'send' }, { ends: 'send', what: 'form' }]) {
      const { pressed, reason } = await run(
        [[type('Email', 'ana'), key('return', mark)]],
        () => at,
        { app, bundle, more: [{ role: 'AXButton', label: 'Enviar' }] },
      )

      assert.deepEqual(pressed, [], `${app} ${at.role} ${reason}`)
    }
})

test('a part not read, or a field in a sheet, counts as one that may invite', async () => {
  const mark = { ends: 'send', what: 'message' }
  const guests = () => ({ role: 'AXTextField', label: 'Convidados' })
  const calendar = { app: 'Calendar', bundle: 'com.apple.iCal', sends: false, cut: true } as const

  for (const more of [{}, mark])
    assert.deepEqual((await run([[key('return', more)]], guests, calendar)).pressed, [])
  const add = () => ({ role: 'AXTextField', label: 'Adicionar pessoas' })
  const notes = {
    app: 'Notes',
    bundle: 'com.apple.Notes',
    more: [{ role: 'AXSheet', label: '' }, add(), { role: 'AXButton', label: 'Convidar' }],
  }

  assert.deepEqual((await run([[key('return', mark)]], add, notes)).pressed, [])
  // The note itself still takes its new lines.
  const body = await run(
    [[key('return', { ends: 'send', what: 'note' })]],
    () => ({ role: 'AXTextArea' }),
    {
      app: 'Notes',
      bundle: 'com.apple.Notes',
    },
  )

  assert.deepEqual(body.pressed, ['return'])
})

test('a key marked as a form, on a button with nothing typed before, asks as its click does', async () => {
  for (const keys of ['space', 'return'])
    for (const label of ['Registrar', 'Continuar']) {
      const on = () => ({ role: 'AXButton', label })
      const safari = { app: 'Safari', bundle: 'com.apple.Safari', more: [on()] }

      assert.deepEqual((await run([[key(keys, { what: 'form' })]], on, safari)).pressed, [], label)
    }
})

test('a button described as the one that signs up sends, whatever its name', () => {
  for (const description of ['Cadastrar', 'Sign up', 'Create an account'])
    assert.equal(
      endingOfButton({ role: 'AXButton', label: 'Continuar', description })?.ends,
      'send',
      description,
    )
})

test('a link that only opens the page to sign up does not ask, and its button does', () => {
  for (const label of ['Cadastre-se', 'Sign up', 'Inscreva-se', 'Confirmar inscrição']) {
    assert.equal(endingOfLabel(label, 'AXButton'), 'send', label)
    if (!label.startsWith('Confirmar')) assert.equal(endingOfLabel(label, 'AXLink'), null, label)
  }
})

test('cmd+f outside a browser does not make a message a search', async () => {
  const { pressed } = await run(
    [[key('cmd+f'), key('o'), key('i'), key('return')]],
    () => ({ role: 'AXTextField' }),
    { app: 'Messenger', bundle: 'test.messenger' },
  )

  assert.ok(!pressed.includes('return'))
})

test('the name of a button leaves the computer with what is private in it covered', () => {
  const step = readWorkSteps([key('space')])![0]!
  const at = { role: 'AXButton', label: 'Responder a maria@exemplo.com' }
  const asked = keyThatEnds(step, at, { written: true })

  assert.ok(asked?.mark?.to)
  assert.doesNotMatch(asked.mark.to, /maria@/u)
})

test('a Return in the box that looks for a word in the page only searches', async () => {
  const box = () => ({ role: 'AXTextField', label: 'Find on page' })
  const unnamed = () => ({ role: 'AXTextField' })
  const letters = ['4', '2'].map((one) => key(one))

  for (const mark of [{}, { ends: 'send', what: 'form' }, { ends: 'send' }])
    for (const lists of [
      [[key('cmd+f'), ...letters, key('return', mark)]],
      [[key('cmd+f'), ...letters], [key('return', mark)]],
    ]) {
      const { asks, pressed, reason } = await run(lists, box)

      assert.deepEqual([asks, pressed.at(-1)], [[], 'return'], reason)
      // Safari gives that box no name, and a text may be waiting in the page.
      const after = await run([[type('Name')], ...lists], unnamed)

      assert.deepEqual([after.asks, after.pressed.at(-1)], [[], 'return'], after.reason)
    }
  // The same mark in the field of a message is still refused.
  const chat = await run([[key('return', { ends: 'send' })]], () => ({ role: 'AXTextArea' }))

  assert.deepEqual(chat.pressed, [])
})

test('a button that signs someone up asks, and a page of sign-ups does not', () => {
  const signs =
    'Inscrever-se|Quero me inscrever|Fazer inscrição|Cadastrar|Criar conta|Confirmar presença|Sign up|' +
    "Register|Subscribe|Join|Enroll|RSVP|Create account|Inscribirse|S'inscrire|Registrieren|Iscriviti|" +
    'Zarejestruj się|Зарегистрироваться|Зареєструватися|登録する|가입하기|立即注册|ลงทะเบียนเลย'

  for (const label of signs.split('|'))
    assert.equal(endingOfLabel(label, 'AXButton'), 'send', label)
  for (const label of [
    'Inscrições',
    'Inscritos',
    'Cadastros',
    'Registered',
    'Subscriptions',
    'Salvar cadastro',
  ])
    assert.equal(endingOfLabel(label, 'AXButton'), null, label)
})

test('a button that books asks, and a list of bookings does not', () => {
  for (const label of ['Reservar', 'Reservar mesa', 'Book a table', 'Agendar', 'Confirmar reserva'])
    assert.equal(endingOfLabel(label, 'AXButton'), 'send', label)
  for (const label of [
    'Reservas',
    'Reserved',
    'Agenda',
    'Bookmarks',
    'Book details',
    'Confirmar',
    'Concluir',
  ])
    assert.equal(endingOfLabel(label, 'AXButton'), null, label)
})

test('a click may name a field that has no name, and nothing else', () => {
  const click = (role: string, more = {}) => readCall('act', { role, ...more })

  assert.ok(click('AXTextArea'))
  assert.ok(click('AXTextField', { label: '', action: 'click' }))
  assert.equal(click('AXButton'), null)
  assert.equal(click('AXTextArea', { action: 'right_click' }), null)
})

test('the question of a key says the button on the screen, and never what the Bot wrote', async () => {
  const button = { role: 'AXButton', label: 'Cancelar' }
  const space = key('space', { ends: 'delete', to: 'pedido de 2 de abril' })
  const one = await run([[space]], () => button, { more: [button] })

  assert.deepEqual([one.asks, one.names, one.pressed], [['delete'], ['Cancelar'], []])
  // Two of the same name: nobody knows which one has the cursor.
  for (const [step, label] of [
    [space, 'Cancelar'],
    [key('space', { ends: 'send', to: 'Ana' }), 'Concluir'],
  ] as const) {
    const same = { role: 'AXButton', label }
    const two = await run([[step]], () => same, { yes: true, more: [same, same] })

    assert.deepEqual([two.asks, two.pressed], [[], []], two.reason)
  }
})

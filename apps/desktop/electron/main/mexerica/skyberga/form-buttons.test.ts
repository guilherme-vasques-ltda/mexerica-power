// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { fakeMac, fakeSession } from './fake-mac.ts'
import { unsaidEffect } from './form-buttons.ts'
import { readWorkSteps } from './work-step.ts'

const type = (label: string) => ({ action: 'type', role: 'AXTextField', label, text: 'Ana' })

async function run(label: string, mark: object, apart: boolean, yes = false) {
  const mac = fakeMac()
  const safari = mac.windows.Safari!

  mac.front = 'Safari'
  safari.controls.push({
    role: 'AXButton',
    label,
    press: (now) => {
      now.sent.push(label)
      now.windows.Safari!.controls.push({ role: 'AXStaticText', label: 'Received' })
    },
  })
  const { steps, controller, hold } = await fakeSession(mac, { bar: false })
  let asks = 0

  hold.subscribe((now) => {
    if (!now) return
    asks++
    assert.deepEqual(mac.sent, [], 'nothing goes out before the answer')
    hold.shown(now.id, now.check)
    setTimeout(() => (yes ? hold.accept(now.id) : hold.cancel(now.id)), 5)
  })
  const fields = [type('Name'), type('Email')]
  const press = { action: 'click', role: 'AXButton', label, ...mark }

  for (const list of apart ? [fields, [press]] : [[...fields, press]]) {
    const id = randomUUID()

    steps.start(controller.grant()!, 'turn', id, readWorkSteps(list)!)
    await steps.wait(id, 20_000)
  }

  return [asks, mac.sent.length]
}

const NAMES =
  'Quero participar|Tô dentro|Garantir minha vaga|Count me in|Continuar|OK|Cadastrar|Inscrever-se|Sign up|Go'

test('a button of a form asks before it goes out, whatever its name and however it is marked', async () => {
  for (const label of NAMES.split('|'))
    for (const mark of [{ what: 'form' }, { what: 'form', ends: 'send' }]) {
      assert.deepEqual(await run(label, mark, false), [1, 0], label)
      // Its fields typed in an earlier call: it may be refused with no question, and never goes out.
      assert.equal((await run(label, mark, true))[1], 0, label)
    }
  assert.deepEqual(await run('Quero participar', { what: 'form' }, false, true), [1, 1])
})

test('a button that signs someone up never goes out with no mark', async () => {
  for (const label of ['Quero participar', 'Cadastrar', 'Inscrever-se', 'Sign up', 'Register'])
    for (const apart of [false, true]) assert.equal((await run(label, {}, apart))[1], 0, label)
})

test('a button that books or orders never goes out with no mark and no yes', async () => {
  for (const label of ['Reservar', 'Reserve', 'Book', 'Encomendar', 'Order now', 'Buchen'])
    for (const apart of [false, true]) assert.equal((await run(label, {}, apart))[1], 0, label)
  for (const label of ['Book', 'Encomendar']) assert.deepEqual(await run(label, {}, false), [1, 0])
})

test('a button nobody knows is not pressed until the Agent says what it does', async () => {
  for (const label of ['Tô dentro', 'Garantir minha vaga', 'Count me in', 'Continuar', 'OK', '→'])
    for (const apart of [false, true]) assert.deepEqual(await run(label, {}, apart), [0, 0], label)
  assert.deepEqual(await run('Calcular frete', { what: 'other' }, false), [0, 1])
})

test('common buttons of a filled page are pressed at once, with nothing said of them', async () => {
  const names =
    'Próximo|Voltar|Buscar|Salvar|Cancelar|Fechar|Editar|Adicionar|Atualizar|Ver detalhes|Mostrar mais|' +
    'Menu|Ajuda|Filtrar|Ordenar por preço|Copiar link|Imprimir|Expandir|Escolher data|12'

  for (const label of names.split('|')) assert.deepEqual(await run(label, {}, false), [0, 1], label)
})

test('the text inside such a button counts as the button', async () => {
  const asked: string[] = []
  const on = (name: string) => async (role: string) => {
    asked.push(role)

    return { role: 'AXButton', name }
  }
  const [text] = readWorkSteps([{ action: 'click', role: 'AXStaticText', label: 'Tô dentro' }])!

  assert.equal(await unsaidEffect(text!, on('Tô dentro')), true)
  assert.equal(await unsaidEffect(text!, on('Ver detalhes')), false)
  assert.equal(await unsaidEffect(text!, async () => null), false)
  assert.deepEqual(asked, ['AXStaticText', 'AXStaticText'])
})

/** What goes out of a filled page after each list of steps, one call each, with every question refused. */
async function calls(
  lists: object[][],
  { part, turns = false }: { part?: string; turns?: boolean },
) {
  const mac = fakeMac()
  const safari = mac.windows.Safari!
  const press = (now: typeof mac) => void now.sent.push('pressed')

  mac.front = 'Safari'
  const inside = safari.controls.push({ role: 'AXButton', label: 'Tô dentro', press }) - 1

  if (part) safari.controls.push({ role: part, label: 'Tô dentro', inside, press })
  const { steps, controller, hold } = await fakeSession(mac, { bar: false })

  hold.subscribe((now) => {
    if (!now) return
    hold.shown(now.id, now.check)
    setTimeout(() => hold.cancel(now.id), 5)
  })
  let reason: string | undefined

  for (const [at, list] of [[type('Name'), type('Email')], ...lists].entries()) {
    const id = randomUUID()
    let readings = 0

    // The first look at the page for the press gets no answer.
    mac.reading = () => {
      if (at && part && ++readings === 1) mac.blind = 1
    }
    steps.start(
      controller.grant()!,
      turns ? `turn ${String(at)}` : 'turn',
      id,
      readWorkSteps(list)!,
    )
    reason = (await steps.wait(id, 20_000))?.steps.at(-1)?.reason
  }

  return { sent: mac.sent, reason }
}
const join = (mark = {}, role = 'AXButton') => ({
  action: 'click',
  role,
  label: 'Tô dentro',
  ...mark,
})
const SENDS = { what: 'form', ends: 'send' }

test('a button the Agent said sends is not pressed by calling it something else', async () => {
  const fields = [type('Name'), type('Email')]

  for (const turns of [false, true])
    for (const lists of [
      [[...fields, join(SENDS)], [join({ what: 'other' })]],
      [[join()], [join(SENDS)], [join({ what: 'other' })]],
    ])
      assert.deepEqual((await calls(lists, { turns })).sent, [], JSON.stringify([turns, lists]))
})

test('only what leaves the text on the page goes unasked', async () => {
  assert.deepEqual(await calls([[join({ what: 'message' })]], {}), {
    sent: [],
    reason: 'effect_unknown',
  })
  for (const role of ['AXStaticText', 'AXImage', 'AXGroup', 'AXHeading', 'AXCell', 'AXUnknown'])
    for (const mark of [{}, { what: 'form' }])
      assert.deepEqual(
        await calls([[join(mark, role)]], { part: role }),
        { sent: [], reason: 'effect_unknown' },
        role,
      )
})

test('a name that shows something and then does more is in doubt', async () => {
  for (const label of ['Escolher e confirmar', 'Choose and book', 'Select and continue'])
    assert.deepEqual(await run(label, {}, false), [0, 0], label)
})

test('what only moves, searches, saves or cancels does not ask', async () => {
  for (const label of ['Próximo', 'Next →', 'Voltar', 'Buscar', 'Salvar', 'Cancelar', 'Cancel'])
    assert.deepEqual(await run(label, { what: 'form' }, false), [0, 1], label)
})

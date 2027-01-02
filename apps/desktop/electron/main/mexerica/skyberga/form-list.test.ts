// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A form with a name to fill in and a list to choose from, as a page to book a room. It goes only
// after a yes to a question that shows what the list has chosen.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { fakeMac, fakeSession } from './fake-mac.ts'
import { textFingerprint } from './step-draft.ts'
import { readWorkSteps } from './work-step.ts'

import type { FakeControl, FakeMac } from './fake-mac.ts'

const type = (label: string, text: string) => ({ action: 'type', role: 'AXTextField', label, text })
const click = (role: string, label: string) => ({ action: 'click', role, label })
const NAME = type('Nome', 'Nair Lua')
const OPEN = click('AXPopUpButton', 'Quarto')
const TAKE = click('AXMenuItem', 'Solteiro')
const SEND = { ...click('AXButton', 'Reservar'), ends: 'send', what: 'form' }
const SHOWN = 'Nome: Nair Lua\nQuarto: Solteiro\n\n\nReservar'

type Page = {
  list?: Partial<FakeControl>
  boxes?: FakeControl[]
  /** What the list has once an item is taken, when it is not that one. */
  takes?: string
  /** How long the page takes to show it. */
  after?: number
  meanwhile?: (mac: FakeMac) => void
}

async function run(
  calls: object[][],
  { list, boxes = [], takes, after = 0, meanwhile }: Page = {},
) {
  const mac = fakeMac()
  const safari = mac.windows.Safari!
  const inside = 0
  const room = (now: FakeMac) =>
    now.windows.Safari!.controls.find(({ role }) => role === 'AXPopUpButton')!

  mac.front = 'Safari'
  safari.tab = '100:0/helper:1:1'
  safari.title = 'Reserva'
  safari.controls = [
    { role: 'AXWebArea', label: 'Reserva' },
    { role: 'AXTextField', label: 'Nome', inside },
    { role: 'AXPopUpButton', label: 'Quarto', title: 'Quarto', value: 'Casal', inside, ...list },
    ...['Casal', 'Solteiro'].map((label) => ({
      role: 'AXMenuItem',
      label,
      inside: 2,
      press: (now: FakeMac) => {
        setTimeout(() => {
          room(now).value = takes ?? label
        }, after)
      },
    })),
    ...boxes.map((box) => ({ inside, ...box })),
    {
      role: 'AXButton',
      label: 'Reservar',
      inside,
      press: (now) => {
        now.sent.push(`${now.windows.Safari!.controls[1]!.value},${room(now).value}`)
        now.windows.Safari!.controls.push({ role: 'AXStaticText', label: 'Recebido', inside })
      },
    },
  ]
  mac.checkDraft = ({ text }) =>
    safari.controls.some(({ value }) => textFingerprint(value ?? '') === text)
  mac.message = ({ draft }) => safari.controls[((draft?.bounds.y ?? 0) - 10) / 30]?.value ?? ''
  const { steps, controller, hold } = await fakeSession(mac, { bar: false })
  const asks: (string | null | undefined)[] = []
  let reason: string | undefined

  hold.subscribe((now) => {
    if (!now) return
    asks.push(now.message)
    assert.deepEqual(mac.sent, [], 'nothing leaves before the yes')
    hold.shown(now.id, now.check)
    setTimeout(() => {
      meanwhile?.(mac)
      hold.accept(now.id)
    }, 5)
  })
  for (const list of calls) {
    const id = randomUUID()

    steps.start(controller.grant()!, 'turn', id, readWorkSteps(list)!)
    reason = (await steps.wait(id, 20_000))?.steps.at(-1)?.reason
  }

  return { asks, sent: mac.sent, reason }
}

const sent = { asks: [SHOWN], sent: ['Nair Lua,Solteiro'], reason: undefined }
const refused = { asks: [], sent: [], reason: 'recipient_unknown' }

test('a name and an item of a list go after a yes to a question that shows both', async () => {
  for (const calls of [
    [[NAME, OPEN, TAKE, SEND]],
    [[OPEN, TAKE, NAME, SEND]],
    [[NAME], [OPEN], [TAKE], [SEND]],
    [
      [NAME, OPEN],
      [TAKE, SEND],
    ],
    // Taken twice: what counts is the last one.
    [[NAME, OPEN, click('AXMenuItem', 'Casal'), OPEN, TAKE, SEND]],
  ])
    assert.deepEqual(await run(calls), sent, JSON.stringify(calls))
})

test('a page that shows the item in the list only a moment later is waited for', async () => {
  for (const calls of [[[NAME, OPEN, TAKE, SEND]], [[NAME, OPEN, TAKE], [SEND]]])
    assert.deepEqual(await run(calls, { after: 700 }), sent, JSON.stringify(calls))
})

test('a list nobody chose from, or that did not take what was asked, proves no form', async () => {
  for (const calls of [
    [[NAME, SEND]],
    [[NAME, OPEN, SEND]],
    [[NAME], [OPEN], [SEND]],
    // An item of a menu that is not of a list opened right before it.
    [[NAME, TAKE, SEND]],
    [[OPEN, NAME, TAKE, SEND]],
    [[OPEN], [NAME], [TAKE], [SEND]],
  ])
    assert.deepEqual(await run(calls), refused, JSON.stringify(calls))
  assert.deepEqual(await run([[NAME, OPEN, TAKE, SEND]], { takes: 'Casal' }), refused)
})

test('a list that names who it is for, or who gets in, is left to the person', async () => {
  for (const label of ['Enviar para', 'Convidado', 'Permissão', 'Destinatário']) {
    const calls = [[NAME, click('AXPopUpButton', label), TAKE, SEND]]

    assert.deepEqual(await run(calls, { list: { label, title: label } }), refused, label)
    const other = { role: 'AXPopUpButton', label, title: label, value: 'Ana' }

    assert.deepEqual(await run([[NAME, OPEN, TAKE, SEND]], { boxes: [other] }), refused, label)
  }
})

test('a list changed while it was asked about is asked about again', async () => {
  const during = await run([[NAME, OPEN, TAKE, SEND]], {
    boxes: [{ role: 'AXPopUpButton', label: 'Andar', title: 'Andar', value: '1' }],
    meanwhile: (mac) => {
      mac.windows.Safari!.controls[5]!.value = '2'
    },
  })
  const asked = (floor: number) => SHOWN.replace('Solteiro', `Solteiro\nAndar: ${floor}`)

  assert.deepEqual(during.asks, [asked(1), asked(2)])
  assert.deepEqual(during.sent, ['Nair Lua,Solteiro'])
})

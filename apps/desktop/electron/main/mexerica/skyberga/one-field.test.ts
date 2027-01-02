// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The form of a page with one field: it goes only with an option chosen, after a yes to a question
// that shows the field, its text, the option and the button. Anything in doubt sends nothing.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { fakeMac, fakeSession } from './fake-mac.ts'
import { FORM_MAX } from './one-field.ts'
import { textFingerprint } from './step-draft.ts'
import { readWorkSteps } from './work-step.ts'

import type { FakeControl, FakeMac } from './fake-mac.ts'

type Page = {
  /** The name of the field, and of any other box the page has. */
  field?: string
  boxes?: FakeControl[]
  option?: Partial<FakeControl>
  button?: string
  /** The option is a tab, as Safari reads one: a radio button that says it is selected. */
  tab?: true
  /** The option never says it is chosen, as a tab that tells nothing of its state. */
  mute?: true
  /** What happens while the question is open. */
  meanwhile?: (mac: FakeMac) => void
  answer?: 'yes' | 'no'
  /** As a page too long to be read whole. */
  cut?: true
  /** What the helper reads in the field, when it is not just what was typed. */
  message?: () => string
}

/** Whether the last list of the run before was refused as the form of a page with a single text. */
let single: true | undefined

const type = (label: string, text: string) => ({ action: 'type', role: 'AXTextField', label, text })
const click = (role: string, label: string) => ({ action: 'click', role, label })
const send = (label: string) => ({ ...click('AXButton', label), ends: 'send', what: 'form' })

/** A page as Safari reads one: everything of it is inside its web area. */
async function run(calls: object[][], page: Page = {}) {
  const { field = 'Matrícula', option = {}, button = 'Emitir', answer = 'yes' } = page
  const mac = fakeMac()
  const safari = mac.windows.Safari!
  const inside = 0
  const pick: FakeControl = { role: 'AXRadioButton', label: 'março', on: false, inside, ...option }

  if (page.tab) pick.selected = !!pick.on
  pick.press = (now) => {
    const all = now.windows.Safari!.controls
    const at = all.find(({ label }) => label === pick.label)!

    if (!page.mute) at.on = !at.on
    if (page.tab) at.selected = at.on
    // Something of the page changes with it, as where a choice shows what it costs.
    all.push({ role: 'AXStaticText', label: String(all.length), inside })
  }
  mac.front = 'Safari'
  safari.tab = '100:0/helper:1:1'
  safari.title = 'Segunda via'
  if (page.cut) safari.cut = true
  safari.controls = [
    { role: 'AXWebArea', label: 'Segunda via' },
    { role: 'AXTextField', ...(field && { label: field }), inside },
    ...(page.boxes ?? []).map((box) => ({ inside, ...box })),
    pick,
    {
      role: 'AXButton',
      label: button,
      inside,
      press: (now) => {
        const all = now.windows.Safari!.controls

        now.sent.push(
          [all[1]!.value, ...all.filter(({ on }) => on).map(({ label }) => label)].join(),
        )
        all.push({ role: 'AXStaticText', label: 'Recebido', inside })
      },
    },
  ]
  const typed = () => safari.controls[1]!.value ?? ''

  // As the helper does: the field still has to show what was typed in it.
  mac.checkDraft = ({ text }) =>
    safari.controls.some(({ value }) => textFingerprint(value ?? '') === text)
  mac.message = page.message ?? typed
  const { steps, controller, hold } = await fakeSession(mac, { bar: false })
  const asks: (string | null | undefined)[] = []
  const tos: (string | null)[] = []
  let reason: string | undefined

  hold.subscribe((now) => {
    if (!now) return
    asks.push(now.message)
    tos.push(now.to)
    assert.deepEqual(mac.sent, [], 'nothing leaves before the yes')
    hold.shown(now.id, now.check)
    setTimeout(() => {
      page.meanwhile?.(mac)
      if (answer === 'yes') hold.accept(now.id)
      else hold.cancel(now.id)
    }, 5)
  })
  for (const list of calls) {
    const id = randomUUID()

    steps.start(controller.grant()!, 'turn', id, readWorkSteps(list)!)
    const report = await steps.wait(id, 20_000)

    reason = report?.steps.at(-1)?.reason
    single = report?.oneField
  }

  return { asks, tos, sent: mac.sent, reason }
}

const FIELD = type('Matrícula', '12345')
const PICK = click('AXRadioButton', 'março')
const SEND = send('Emitir')
// The field with its text, the options chosen, the boxes ticked and the button: always four lines.
const SHOWN = 'Matrícula: 12345\nmarço\n\nEmitir'
const refused = { asks: [], tos: [], sent: [], reason: 'recipient_unknown' }

test('one field and an option go after a yes to a question that shows all of it', async () => {
  for (const calls of [
    [[FIELD], [PICK], [SEND]],
    [[FIELD, PICK, SEND]],
    [[PICK], [FIELD], [SEND]],
    [[PICK, FIELD, SEND]],
  ])
    assert.deepEqual(
      await run(calls),
      { asks: [SHOWN], tos: ['lab.test'], sent: ['12345,março'], reason: undefined },
      JSON.stringify(calls),
    )
  const box = { option: { role: 'AXCheckBox', label: 'Aceito os termos' } }
  const ticked = await run([[FIELD, click('AXCheckBox', 'Aceito os termos'), SEND]], box)

  assert.deepEqual(ticked.asks, ['Matrícula: 12345\n\nAceito os termos\nEmitir'])
  assert.deepEqual(ticked.sent, ['12345,Aceito os termos'])
})

test('a no, or no answer to it, sends nothing', async () => {
  const no = await run([[FIELD, PICK, SEND]], { answer: 'no' })

  assert.deepEqual([no.asks, no.sent, no.reason], [[SHOWN], [], undefined])
})

test('a text that is another by the time of the yes sends nothing', async () => {
  const changed = await run([[FIELD], [PICK], [SEND]], {
    meanwhile: (mac) => {
      mac.windows.Safari!.controls[1]!.value = '99999'
    },
  })

  assert.deepEqual([changed.asks, changed.sent], [[SHOWN], []])
})

test('with no option chosen, one field and a button stay a message to nobody', async () => {
  assert.deepEqual(await run([[FIELD], [SEND]]), refused)
  assert.deepEqual(await run([[FIELD, SEND]]), refused)
})

test('a refusal says when the page has a single text, which no other try sends', async () => {
  const list = { role: 'AXPopUpButton', label: 'Mês' }
  const other = { role: 'AXTextField', label: 'Nome', value: 'Ana' }
  const open = click('AXPopUpButton', 'Mês')

  for (const [calls, page, said] of [
    // No option chosen, a choice from a list, or the button alone in a later call.
    [[[FIELD, SEND]], {}, true],
    [[[FIELD, open, SEND]], { boxes: [list] }, true],
    [[[FIELD], [open], [SEND]], { boxes: [list] }, true],
    [[[FIELD, PICK, SEND]], { boxes: [list] }, true],
    // Another field holds a text: it may be a form of many, which filling it in one call sends.
    [[[FIELD, PICK, SEND]], { boxes: [other] }, undefined],
    // A message to nobody is not a form.
    [[[FIELD, { ...SEND, what: 'message' }]], {}, undefined],
    // Too long to be read whole, nobody knows how many there are.
    [[[FIELD, PICK, SEND]], { cut: true }, undefined],
  ] as const) {
    const told = JSON.stringify([calls, page])

    assert.deepEqual(await run(calls as never, page as Page), refused, told)
    assert.equal(single, said, told)
  }
  await run([[FIELD, PICK, SEND]])
  assert.equal(single, undefined)
})

test('a tab is no option: pressed after the text, nothing goes', async () => {
  const group = { role: 'AXTabGroup', label: 'Pessoas' }
  const pages: Page[] = [
    // As Safari reads a tab, in a group of tabs or alone: a radio button of no other kind.
    { tab: true },
    { tab: true, option: { on: true } },
    { tab: true, boxes: [group], option: { inside: 2 } },
    { mute: true },
    // As another browser may: a kind of its own.
    { option: { subrole: 'AXTabButton' } },
    { option: { subrole: 'AXTabButton', on: true } },
  ]

  for (const page of pages)
    for (const calls of [[[FIELD], [PICK], [SEND]], [[FIELD, PICK, SEND]]])
      assert.deepEqual(await run(calls, page), refused, JSON.stringify([page, calls]))
})

test('only a plain radio button or box counts, and only when it says it is not selected', async () => {
  const box = click('AXCheckBox', 'março')

  for (const option of [
    { role: 'AXCheckBox', subrole: 'AXSwitch' },
    { role: 'AXCheckBox', subrole: 'AXToggle' },
    { role: 'AXCheckBox', selected: undefined },
  ])
    assert.deepEqual(await run([[FIELD, box, SEND]], { option }), refused, JSON.stringify(option))
  assert.deepEqual(await run([[FIELD, PICK, SEND]], { option: { selected: undefined } }), refused)
})

test('only a field that asks for one thing counts, and a name of a message wins', async () => {
  for (const field of [
    'Comentário',
    'Comment',
    'Respuesta',
    'Responder',
    'Nachricht',
    'Antwort',
    'Сообщение',
    'メッセージ',
    'Escreva aqui',
    'Type here',
    'Aa',
    'Quem vem',
    'Nome do destinatário',
    'E-mail message',
    'Fale com o time',
    'Tag people',
    'Como foi o seu dia?',
    'Escreva para Ana da Rua',
    'Conte algo sobre a cidade',
    'Ask Ana anything about time',
    'Grupo Cidade Alta',
    'Para (nome ou e-mail)',
    'Convidado (e-mail)',
  ])
    assert.deepEqual(await run([[type(field, '12345'), PICK, SEND]], { field }), refused, field)
  for (const field of ['お名前', 'Digite sua matrícula', 'Data de nascimento', 'Nome completo *'])
    assert.equal((await run([[type(field, '12345'), PICK, SEND]], { field })).sent.length, 1, field)
})

test('a form of several fields goes as before, but not after a tab or to let someone in', async () => {
  const name = { role: 'AXTextField', label: 'Nome' }
  const both = [FIELD, type('Nome', 'Nair')]

  // Its question says the site alone, as before.
  assert.deepEqual(await run([both, [PICK], [SEND]], { boxes: [name] }), {
    asks: [undefined],
    tos: ['lab.test'],
    sent: ['12345,março'],
    reason: undefined,
  })
  const tabs: Page[] = [
    { boxes: [name], tab: true },
    { boxes: [name], mute: true },
    { boxes: [name], option: { subrole: 'AXTabButton' } },
  ]

  for (const tab of tabs) {
    for (const calls of [[both, [PICK], [SEND]], [[...both, PICK, SEND]], [both, [PICK, SEND]]])
      assert.deepEqual(await run(calls, tab), refused, JSON.stringify([tab, calls]))
    // A tab pressed before the text only brought the form up.
    assert.equal((await run([[PICK, ...both, SEND]], tab)).sent.length, 1, JSON.stringify(tab))
  }
  // A box ticked and unticked after the text is still a box of the form.
  const box = click('AXCheckBox', 'março')
  const unticked = { boxes: [name], option: { role: 'AXCheckBox' } }

  assert.equal((await run([[...both, box, box, SEND]], unticked)).sent.length, 1)
  const invite = { boxes: [name], button: 'Convidar' }

  assert.deepEqual(await run([[...both, PICK, send('Convidar')]], invite), refused)
  assert.deepEqual(await run([both, [PICK], [send('Convidar')]], invite), refused)
})

test('a button that invites, shares or lets someone in is not the button of a form', async () => {
  for (const button of [
    'Convidar',
    'Compartilhar',
    'Encaminhar',
    'Dar acesso',
    'Invite',
    'Share',
    'Adicionar membro',
    'Add people',
    'Autorizar',
    'Permitir',
    'Dar permissão',
    'Tornar administrador',
    'Promover',
    'Dar cargo',
  ])
    assert.deepEqual(
      await run(
        [[type('E-mail', 'ana@lab.test'), click('AXRadioButton', 'Administrador'), send(button)]],
        { field: 'E-mail', option: { label: 'Administrador' }, button },
      ),
      refused,
      button,
    )
})

test('text the Bot did not type, in any other box of the page, sends nothing', async () => {
  for (const box of [
    { role: 'AXTextArea', label: 'Observações', value: 'ligar antes' },
    { role: 'AXTextArea', value: 'ligar antes' },
    { role: 'AXTextField', label: 'Mensagem', value: 'ligar antes' },
    // It asks for one thing too, but the question has no line for it.
    { role: 'AXTextField', label: 'Telefone', value: '11 4002-8922' },
    { role: 'AXComboBox', label: 'Cidade', value: 'Recife' },
  ])
    assert.deepEqual(await run([[FIELD, PICK, SEND]], { boxes: [box] }), refused, box.label)
  const empty = await run([[FIELD, PICK, SEND]], {
    boxes: [{ role: 'AXTextArea', label: 'Observações' }],
  })

  assert.deepEqual(empty.sent, ['12345,março'])
})

test('an option no longer chosen by the time of the send, or of the yes, sends nothing', async () => {
  // Pressed twice, it is off again.
  assert.deepEqual(await run([[FIELD, PICK, PICK, SEND]]), refused)
  const during = await run([[FIELD, PICK, SEND]], {
    meanwhile: (mac) => {
      mac.windows.Safari!.controls.find(({ label }) => label === 'março')!.on = false
    },
  })

  assert.deepEqual([during.asks, during.sent], [[SHOWN], []])
})

test('every option chosen on the page is in the question, whoever chose it', async () => {
  const copy = { role: 'AXCheckBox', label: 'Enviar cópia a todos', on: true }
  const both = 'Matrícula: 12345\nmarço\nEnviar cópia a todos\nEmitir'
  const before = await run([[FIELD, PICK, SEND]], { boxes: [copy] })

  assert.deepEqual([before.asks, before.sent], [[both], ['12345,Enviar cópia a todos,março']])
  // Ticked while the question was open: that yes was not for it, so it is asked about again.
  const during = await run([[FIELD, PICK, SEND]], {
    boxes: [{ ...copy, on: false }],
    meanwhile: (mac) => {
      mac.windows.Safari!.controls.find(({ label }) => label === copy.label)!.on = true
    },
  })

  assert.deepEqual(during.asks, [SHOWN, both])
  // The tab in front is what the page shows, not something the form takes.
  const tab = { role: 'AXRadioButton', label: 'Ana', on: true, selected: true }

  assert.deepEqual((await run([[FIELD, PICK, SEND]], { boxes: [tab] })).asks, [SHOWN])
})

test('a choice the question has no line for sends nothing', async () => {
  for (const box of [
    { role: 'AXCheckBox', subrole: 'AXSwitch', label: 'Enviar cópia a todos', on: true },
    { role: 'AXCheckBox', on: true },
    { role: 'AXCheckBox', label: 'Enviar cópia a todos', on: true, selected: undefined },
    // A box that says it is selected, as a tab does, is still a box that goes with the form.
    { role: 'AXCheckBox', label: 'Enviar cópia a todos', on: true, selected: true },
    { role: 'AXSecureTextField' },
    { role: 'AXMenuButton', label: 'Público: todos' },
    { role: 'AXCheckBox', label: 'Enviar cópia a todos' },
    { role: 'AXPopUpButton', label: 'Todos' },
    { role: 'AXSlider', label: 'Prioridade' },
    { role: 'AXIncrementor' },
    { role: 'AXList', label: 'Quem recebe' },
  ])
    assert.deepEqual(
      await run([[FIELD, PICK, SEND]], { boxes: [box] }),
      refused,
      JSON.stringify(box),
    )
  // A list of the text of the page, and the arrows of the field itself, are no choice.
  for (const box of [
    { role: 'AXList', subrole: 'AXContentList', label: 'Como funciona' },
    { role: 'AXIncrementor', inside: 1 },
  ])
    assert.deepEqual(
      (await run([[FIELD, PICK, SEND]], { boxes: [box] })).sent,
      ['12345,março'],
      JSON.stringify(box),
    )
})

test('a field that also holds something that is not text is left to the person', async () => {
  const object = () => '12345\ufffc'

  assert.deepEqual(await run([[FIELD, PICK, SEND]], { message: object }), {
    ...refused,
    reason: 'locked',
  })
  // Put there while the question was open: the helper reads it, the text typed is the same.
  const during = await run([[FIELD, PICK, SEND]], {
    meanwhile: (mac) => {
      mac.message = object
    },
  })

  assert.deepEqual([during.asks, during.sent], [[SHOWN], []])
})

test('what does not fit whole in the question, or cannot be shown, is left to the person', async () => {
  const locked = { ...refused, reason: 'locked' }
  const long = 'a'.repeat(FORM_MAX)

  assert.deepEqual(await run([[type('Matrícula', long), PICK, SEND]]), locked)
  // What looks like a code is never shown in the bar, so it is not asked about either.
  for (const code of ['482913', 'AB12-CD34'])
    assert.deepEqual(await run([[type('Matrícula', code), PICK, SEND]]), locked, code)
  // A name that breaks the line would show part of itself as a line that is not its own.
  for (const label of ['a\nBotão: Cancelar', 'a\u2028b', 'a\u2029b']) {
    const boxes = [{ role: 'AXCheckBox', label, on: true }]

    assert.deepEqual(await run([[FIELD, PICK, SEND]], { boxes }), locked, JSON.stringify(label))
  }
  assert.deepEqual(await run([[FIELD, PICK, SEND]], { cut: true }), refused)
})

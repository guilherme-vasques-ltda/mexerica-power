// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A notice that speaks of deleting: what goes on from it is asked about with its own words.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { jumpClock } from '../../../../test-fixtures/clock/jump-clock.ts'
import { aimKey } from './aim.ts'
import { asksFirst } from './click-question.ts'
import { focusFacts } from './confirm-policy.ts'
import { decodeDriverAx } from './driver-ax.ts'
import { fakeMac, fakeSession } from './fake-mac.ts'
import { deletingNotice } from './notice-deletes.ts'
import { readWorkSteps } from './work-step.ts'

import type { Aim } from './aim.ts'
import type { FakeControl, FakeMac } from './fake-mac.ts'

jumpClock()

const DELETES = 'Apagar 12 arquivos para sempre?'
const RETURN = { action: 'keys', keys: 'return' }
const click = (label: string, extra = {}) => ({
  action: 'click',
  role: 'AXButton',
  label,
  ...extra,
})

type Run = {
  texts?: string[]
  buttons?: string[]
  /** What is in the window behind it. */
  behind?: FakeControl[]
  role?: string
  cut?: true
  /** The button with the cursor, for a key. */
  at?: { role: string; label?: string; main?: string }
  /** Runs while the question is up. */
  meanwhile?: (controls: FakeControl[], mac: FakeMac) => void
  first?: { step: object; next: string[] }
}

/** An app with this notice over it, and what was asked and pressed. */
async function press(
  step: object,
  {
    texts = [DELETES],
    buttons = ['Cancelar', 'OK'],
    behind = [],
    role = 'AXWindow',
    cut,
    at,
    meanwhile,
    first,
  }: Run = {},
) {
  const mac = fakeMac()
  const notes = mac.windows.Notes!
  const over = (says: string[]): FakeControl[] => [
    ...behind,
    { role, label: '', notice: true },
    ...says.map((label) => ({ role: 'AXStaticText', label, inside: behind.length })),
    ...buttons.map((label) => ({
      role: 'AXButton',
      label,
      inside: behind.length,
      press: () => {
        mac.sent.push(label)
        notes.controls.push({ role: 'AXStaticText', label: `Got ${label}` })
      },
    })),
  ]

  Object.assign(notes, { bundle: 'test.files', app: 'Files', cut })
  notes.controls = first
    ? [
        {
          role: 'AXButton',
          label: 'Apagar velho.txt',
          press: () => {
            mac.sent.push('first')
            notes.controls = over(first.next)
          },
        },
      ]
    : over(texts)
  mac.front = 'Notes'
  if (at) mac.focusOf = () => at
  notes.key = (_, what) => void mac.sent.push('key:' + what)
  const { steps, controller, hold } = await fakeSession(mac, { bar: false })
  const asked: [string, string | null, string | null | undefined][] = []

  hold.subscribe((now) => {
    if (!now) return
    asked.push([now.kind, now.to, now.message])
    meanwhile?.(notes.controls, mac)
    hold.shown(now.id, now.check)
    hold.accept(now.id)
  })
  let last
  const run = async (one: object, id: string) => {
    steps.start(controller.grant()!, 'turn', id, readWorkSteps([one])!)
    last = await steps.wait(id, 60_000)
  }

  if (first) await run(first.step, 'first')
  await run(step, 'work')

  return { asked, sent: mac.sent, reason: last!.steps.at(-1)?.reason }
}

for (const label of ['OK', 'Sim', 'Continuar', 'Formatar', 'Instalar'])
  for (const role of ['AXWindow', 'AXSheet'])
    test(`${label} in a notice that deletes is asked about, in an ${role}`, async () => {
      const { asked, sent } = await press(click(label), { buttons: ['Cancelar', label], role })

      assert.deepEqual(asked, [['approve', label, DELETES]])
      assert.deepEqual(sent, [label])
    })

test('the question says all that the notice says', async () => {
  const texts = ['Formatar o disco Fotos?', 'Todos os dados serão apagados.']
  const { asked } = await press(click('Formatar'), { texts, buttons: ['Cancelar', 'Formatar'] })

  assert.deepEqual(asked, [['approve', 'Formatar', texts.join('\n')]])
})

test('marked as deleting by the Bot, it is asked once, with the same words', async () => {
  const { asked, sent } = await press(click('OK', { ends: 'delete', to: 'nada' }))

  assert.deepEqual([asked, sent], [[['approve', 'OK', DELETES]], ['OK']])
})

for (const label of [
  'Cancelar',
  'Não',
  'Fechar',
  'Agora não',
  'Mais tarde',
  'Salvar',
  'Manter',
  'Ajuda',
])
  test(`${label} in a notice that deletes takes no question`, async () => {
    const { asked, sent } = await press(click(label), { buttons: [label, 'OK'] })

    assert.deepEqual([asked, sent], [[], [label]])
  })

test('a button that says it deletes keeps its own question', async () => {
  const { asked } = await press(click('Esvaziar Lixo'), { buttons: ['Cancelar', 'Esvaziar Lixo'] })

  assert.deepEqual(
    asked.map(([kind, , message]) => [kind, message]),
    [['delete', undefined]],
  )
})

/** Everyday notices, with what goes on from each of them. */
const COMMON: [says: string[], goesOn: string, out?: string][] = [
  [
    ['Deseja salvar as alterações no documento “carta”?', 'As alterações serão perdidas.'],
    'Salvar',
  ],
  [
    ['“recado.txt” já existe. Deseja substituí-lo?', 'O conteúdo atual será sobrescrito.'],
    'Substituir',
  ],
  [['“Mapas” gostaria de usar sua localização.'], 'OK', 'Não Permitir'],
  [['“Vídeo” gostaria de acessar a câmera.'], 'OK', 'Não Permitir'],
  [['“Vídeo” gostaria de acessar o microfone.'], 'OK', 'Não Permitir'],
  [['“Agenda” gostaria de enviar notificações.'], 'Permitir', 'Não Permitir'],
  [['“Notas” deseja acessar arquivos da pasta Mesa.'], 'OK', 'Não Permitir'],
  [['Há uma nova versão disponível.', 'Deseja instalar agora?'], 'Instalar', 'Mais Tarde'],
  [['A atualização está pronta.', 'O app será reiniciado.'], 'Reiniciar', 'Depois'],
  [['Não foi possível conectar ao servidor.'], 'Tentar Novamente'],
  [['O arquivo está em uso por outro app.'], 'Tentar Novamente'],
  [['Não há espaço suficiente no disco.'], 'OK', 'Ajuda'],
  [['O documento não pôde ser aberto.'], 'OK', 'Ajuda'],
  [['Usar o formato do Excel ou o formato ODF?'], 'Usar formato do Excel!', 'Usar formato ODF!'],
  [['Deseja encerrar a chamada?'], 'Encerrar'],
  [['Abrir este link no navegador?'], 'Abrir'],
  [['“Jogo” foi baixado da internet. Deseja abri-lo?'], 'Abrir'],
  [['Deseja restaurar as janelas da última vez?'], 'Restaurar', 'Não Restaurar'],
  [['Deseja tornar este o navegador padrão?'], 'Usar'],
  [['Deseja sair agora?', 'O download em andamento vai parar.'], 'Sair'],
]

test('everyday notices get no new question', () => {
  assert.equal(COMMON.length, 20)
  for (const [says, goesOn, out = 'Cancelar'] of COMMON) {
    const labels = [
      ...says.map((label) => ['AXStaticText', label]),
      ['AXButton', out],
      ['AXButton', goesOn],
    ]
    const nodes = [
      { index: 0, parent_index: null, depth: 0, role: 'AXWindow', notice: true as const },
      ...labels.map(([role, label], at) => ({
        index: at + 1,
        parent_index: 0,
        depth: 1,
        role: role!,
        label,
      })),
    ]

    assert.equal(deletingNotice({ nodes }), null, says[0])
  }
})

test('a notice that only tells of a failure, with one way on, gets no question', async () => {
  const texts = ['Não foi possível apagar o arquivo porque está em uso.']
  const { asked, sent } = await press(click('OK'), { texts, buttons: ['OK'] })

  assert.deepEqual([asked, sent], [[], ['OK']])
})

test('what the message behind a notice says does not count, nor what is written in its field', async () => {
  const behind = [{ role: 'AXStaticText', label: 'Pode apagar todos os arquivos?' }]
  const plain = await press(click('OK'), { texts: ['Abrir o anexo?'], behind })

  assert.deepEqual([plain.asked, plain.sent], [[], ['OK']])
  const node = (index: number, parent: number | null, role: string, label = '') =>
    ({ index, parent_index: parent, role, label, ...(!index && { notice: true }) }) as never
  const written = [
    node(0, null, 'AXSheet'),
    node(1, 0, 'AXStaticText', 'Salvar a nota?'),
    node(2, 0, 'AXTextArea'),
    node(3, 2, 'AXStaticText', DELETES),
    node(4, 0, 'AXButton', 'Cancelar'),
    node(5, 0, 'AXButton', 'OK'),
  ]

  assert.equal(deletingNotice({ nodes: written }), null)
})

test('a button behind a notice that deletes takes no question of it', async () => {
  const { asked } = await press(click('Continuar'), {
    behind: [{ role: 'AXButton', label: 'Continuar' }],
  })

  assert.deepEqual(asked, [])
})

test('a Return in a text of a notice that deletes is not the one of its button', async () => {
  const { asked } = await press(RETURN, { at: { role: 'AXTextArea', label: 'Nota', main: 'OK' } })

  assert.ok(asked.every(([kind]) => kind === 'send'))
})

test('a window that is no notice takes no question for what it says', async () => {
  const mac = fakeMac()
  const notes = mac.windows.Notes!

  notes.controls = [
    { role: 'AXStaticText', label: DELETES },
    { role: 'AXButton', label: 'Cancelar' },
    { role: 'AXButton', label: 'OK', press: () => void mac.sent.push('OK') },
  ]
  mac.front = 'Notes'
  const { steps, controller, hold } = await fakeSession(mac, { bar: false })
  let asked = 0

  hold.subscribe((now) => {
    if (now) asked++
  })
  steps.start(controller.grant()!, 'turn', 'work', readWorkSteps([click('OK')])!)
  await steps.wait('work', 60_000)

  assert.deepEqual([asked, mac.sent], [0, ['OK']])
})

test('a notice that was not read whole stays as it was', async () => {
  const { asked } = await press(click('OK'), { cut: true })

  assert.deepEqual(asked, [])
})

test('a notice that speaks of another amount by then is asked about again', async () => {
  const other = 'Apagar 90 arquivos para sempre?'
  const { asked, sent } = await press(click('OK'), {
    meanwhile: (controls) => {
      controls[1]!.label = other
    },
  })

  assert.deepEqual(asked, [
    ['approve', 'OK', DELETES],
    ['approve', 'OK', other],
  ])
  assert.deepEqual(sent, ['OK'])
})

test('an alert whose window takes another title while the person answers is not pressed', async () => {
  const result = await press(click('OK'), {
    role: 'AXSheet',
    meanwhile: (_, mac) => {
      mac.windows.Notes!.title = 'Another file'
    },
  })

  assert.deepEqual([result.asked.length, result.sent, result.reason], [1, [], 'target_changed'])
})

test('an alert that is not in front any more when the person answers is not pressed', async () => {
  const { asked, sent } = await press(click('OK'), {
    role: 'AXSheet',
    meanwhile: (_, mac) => {
      mac.front = 'Messenger'
    },
  })

  assert.deepEqual([asked.length, sent], [1, []])
})

test('the notice that follows a yes to delete asks with its own words', async () => {
  const says = 'Apagar “velho.txt” e “novo.txt”?'
  const step = { ...click('Apagar velho.txt'), ends: 'delete' }
  const { asked, sent } = await press(click('OK'), { first: { step, next: [says] } })

  assert.deepEqual(asked, [
    ['delete', 'velho.txt', undefined],
    ['approve', 'OK', says],
  ])
  assert.deepEqual(sent, ['first', 'OK'])
})

const CANCEL = { role: 'AXButton', label: 'Cancelar' }

for (const keys of ['return', 'space'])
  test(`${keys} on the button that goes on is asked about`, async () => {
    const at = { role: 'AXButton', label: 'OK' }
    const { asked, sent } = await press({ action: 'keys', keys }, { at })

    assert.deepEqual(asked, [['approve', 'OK', DELETES]])
    assert.deepEqual(sent, ['key:' + keys])
  })

test('a space on the way out takes no question', async () => {
  const { asked, sent } = await press({ action: 'keys', keys: 'space' }, { at: CANCEL })

  assert.deepEqual([asked, sent], [[], ['key:space']])
})

for (const at of [CANCEL, { role: 'AXWindow', label: 'alerta' }])
  for (const known of [true, false])
    test(`a Return asks about the main button, with the cursor on ${at.role}, ${known ? 'told' : 'not told'} which`, async () => {
      const run = async (label: string) =>
        press(RETURN, {
          at: { ...at, ...(known && { main: label }) },
          buttons: ['Cancelar', label],
        })
      const own = await run('OK')
      const named = await run('Apagar')

      assert.deepEqual([own.asked, own.sent], [[['approve', 'OK', DELETES]], ['key:return']])
      assert.deepEqual(
        [named.asked.map(([kind]) => kind), named.sent],
        [['delete'], ['key:return']],
      )
    })

test('a Return that may press one of two such buttons is not pressed', async () => {
  const buttons = ['Cancelar', 'Continuar', 'OK']
  const unknown = await press(RETURN, { at: CANCEL, buttons })
  const told = await press(RETURN, { at: { ...CANCEL, main: 'Continuar' }, buttons })

  assert.deepEqual([unknown.asked, unknown.sent, unknown.reason], [[], [], 'target_changed'])
  assert.deepEqual([told.asked, told.sent], [[['approve', 'Continuar', DELETES]], ['key:return']])
})

for (const main of ['Salvar', 'ok'])
  test(`a Return asks when the main button told is “${main}”, which the notice does not have`, async () => {
    const { asked, sent } = await press(RETURN, { at: { ...CANCEL, main } })

    assert.deepEqual([asked, sent], [[['approve', 'OK', DELETES]], ['key:return']])
  })

test('with a button that saves, a Return that may press one of two that delete is not pressed', async () => {
  const buttons = ['Cancelar', 'Salvar', 'Apagar', 'Apagar tudo']
  const { asked, sent, reason } = await press(RETURN, { at: CANCEL, buttons })

  assert.deepEqual([asked, sent, reason], [[], [], 'target_changed'])
})

/** What TextEdit asks as a new document is closed. */
const CLOSING = [
  {
    texts: [
      'Do you want to keep this new document “Untitled”?',
      'You can choose to save your changes, or delete this document immediately. You can’t undo this action.',
    ],
    buttons: ['Delete', 'Cancel', 'Save'],
  },
  {
    texts: [
      'Deseja manter este novo documento “Sem Título”?',
      'Você pode salvar suas alterações ou apagar este documento imediatamente. Não é possível desfazer esta ação.',
    ],
    buttons: ['Apagar', 'Cancelar', 'Salvar'],
  },
]

for (const { texts, buttons } of CLOSING) {
  const [remove, , save] = buttons as [string, string, string]
  const sheet = { texts, buttons, role: 'AXSheet' }

  test(`${save} in the sheet of a document being closed takes no question about deleting`, async () => {
    const deletes = ([kind, , message]: [string, string | null, unknown]) =>
      kind === 'delete' || message !== undefined
    const clicked = await press(click(save), sheet)
    const told = await press(RETURN, {
      ...sheet,
      at: { role: 'AXButton', label: save, main: save },
    })
    const unknown = await press(RETURN, { ...sheet, at: { role: 'AXTextField', label: 'Nome' } })

    assert.deepEqual([clicked.asked, clicked.sent], [[], [save]])
    assert.deepEqual([told.asked, told.sent], [[], ['key:return']])
    assert.ok(!unknown.asked.some(deletes))
  })

  test(`${remove} in that sheet asks about deleting`, async () => {
    const clicked = await press(click(remove), sheet)
    const main = await press(RETURN, { ...sheet, at: { role: 'AXWindow', main: remove } })

    assert.deepEqual(
      [clicked, main].map(({ asked }) => asked.map(([kind]) => kind)),
      [['delete'], ['delete']],
    )
  })
}

test('the driver tells a dialog and a sheet from a window', () => {
  const element = (element_index: number, role: string, subrole?: string) => ({
    element_index,
    role,
    subrole,
    depth: element_index ? 1 : 0,
    ...(element_index && { parent_index: 0 }),
  })
  const read = (...elements: object[]) =>
    decodeDriverAx(
      {
        pid: 7,
        window_id: 9,
        snapshot_id: 'one',
        elements,
        total_element_count: elements.length,
      },
      { appPid: 7, windowId: 9 },
      {
        frontmost: true,
        displayId: '1',
        scale: 1,
        windowFrame: { x: 0, y: 0, width: 400, height: 200 },
        windowTitle: '',
        appName: 'Files',
        surfaceIdentity: 'window',
      },
      0,
    )?.nodes.map(({ notice }) => notice)

  assert.deepEqual(read(element(0, 'AXWindow', 'AXDialog')), [true])
  assert.deepEqual(read(element(0, 'AXWindow', 'AXSystemDialog')), [true])
  assert.deepEqual(read(element(0, 'AXWindow', 'AXStandardWindow'), element(1, 'AXSheet')), [
    undefined,
    true,
  ])
})

test('a yes is good for the notice it was given to, and for no other', () => {
  const aim = (deletes: string): Aim => ({
    role: 'AXButton',
    name: 'OK',
    beside: null,
    row: deletes,
    ends: null,
    deletes,
  })
  const intent = {
    action: 'click',
    args: { button: 'left' },
    target: { semantic: { role: 'AXButton', redactedLabel: 'OK' } },
  } as unknown as Parameters<ReturnType<typeof asksFirst>>[0]
  const asks = asksFirst(() => ({ wait: async () => null }))
  const agreed = { kind: 'approve', aim: aimKey(aim(DELETES)) } as const

  assert.equal(asks(intent, aim(DELETES), agreed), null)
  assert.equal(typeof asks(intent, aim('Apagar “novo.txt”?'), agreed), 'function')
  assert.equal(typeof asks(intent, aim(DELETES), { kind: 'approve', aim: null }), 'function')
  assert.equal(typeof asks(intent, aim(DELETES)), 'function')
})

test('the helper says which button is the main one', () => {
  const facts = { focus: 'control', role: 'AXTextField', main: 'Save' }

  assert.deepEqual(focusFacts(facts), { role: 'AXTextField', main: 'Save' })
  assert.equal(focusFacts({ ...facts, main: 7 }), null)
})

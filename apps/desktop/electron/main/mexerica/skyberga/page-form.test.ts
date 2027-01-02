// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The fields of a page as the driver tells them on a Mac, and which of them go with its form.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { decodeDriverAx } from './driver-ax.ts'
import { display } from './fake-reading.ts'
import { sightOf } from './window-view.ts'
import { readWorkSteps } from './work-step.ts'

import type { Choice } from './list-choice.ts'

type Raw = { role: string } & Record<string, unknown>

const [FIELD, SAVE] = readWorkSteps([
  { action: 'type', role: 'AXTextField', label: 'Telefone', text: '81 5550-0142' },
  { action: 'click', role: 'AXButton', label: 'Salvar', ends: 'send', what: 'form' },
])!

/** The form of a page with a phone, a button and these. */
function formWith(more: Raw[], choices?: readonly Choice[]) {
  const elements = [
    { role: 'AXWebArea', label: 'Cadastro' },
    { role: 'AXTextField', title: 'Telefone', label: 'Telefone', value: '81 5550-0100' },
    { role: 'AXButton', title: 'Salvar', label: 'Salvar' },
    ...more,
  ].map((one, element_index) => ({
    element_index,
    depth: element_index ? 1 : 0,
    frame: { x: 10, y: 10 + element_index * 20, w: 180, h: 18 },
    ...(element_index && { parent_index: 0 }),
    ...one,
  }))
  const state = decodeDriverAx(
    { pid: 1, window_id: 2, snapshot_id: 'one', elements, total_element_count: elements.length },
    { appPid: 1, windowId: 2 },
    {
      ...display,
      surfaceIdentity: 'w',
      windowTitle: 'Cadastro',
      appName: 'Safari',
      site: 'https://lab.test',
    },
    0,
  )

  assert.ok(state)

  return sightOf(state).oneField?.(FIELD!, [], SAVE!, choices)
}

/** What goes with the phone of a page that also has these. */
const beside = (more: Raw[]) => formWith(more)?.others.map(({ name }) => name)

const text = (title: string, more: object = {}) => ({
  role: 'AXTextField',
  title,
  label: title,
  ...more,
})

test('every field of one line that holds something goes with the form, and an empty one does not', () => {
  const fields = [
    text('Nome', { value: 'Nair Campos' }),
    text('E-mail', { value: 'nair@lab.test' }),
    text('Site', { value: 'https://lab.test/' }),
    text('Filial', { value: 'Centro', enabled: false }),
    text('Busca', { value: 'lua', subrole: 'AXSearchField' }),
    // It holds the very words of its example.
    text('Cidade', { value: 'Recife', placeholder: 'Recife' }),
    text('Andar', { value: 7 }),
    // Left empty, it says no value, only its example.
    text('Rua', { placeholder: 'Rua do exemplo' }),
    text('Bairro', { value: '' }),
  ]

  assert.deepEqual(beside(fields), ['Nome', 'E-mail', 'Site', 'Filial', 'Busca', 'Cidade', 'Andar'])
})

test('the arrows of a field for a number are part of it, and not a choice of their own', () => {
  const arrows = { role: 'AXIncrementor', value: '0' }

  assert.deepEqual(beside([text('Quantidade', { value: '7' }), { ...arrows, parent_index: 3 }]), [
    'Quantidade',
  ])
  assert.equal(beside([text('Quantidade', { value: '7' }), arrows]), undefined)
})

test('anything else inside a field is shown, or leaves the form to the person', () => {
  const tags = text('Etiquetas', { value: 'casa' })
  const within = (one: Raw) => beside([tags, { ...one, parent_index: 3 }])

  assert.deepEqual(within(text('Papel', { value: 'Dona' })), ['Etiquetas', 'Papel'])
  for (const role of [
    'AXTextArea',
    'AXSecureTextField',
    'AXPopUpButton',
    'AXDateTimeArea',
    'AXList',
    'AXSlider',
  ])
    assert.equal(within({ role, title: 'Papel', value: 'Dona' }), undefined, role)
  for (const role of ['AXRadioButton', 'AXCheckBox'])
    assert.equal(within({ role, value: '1' }), undefined, role)
})

test('a date, a scale, a color or a larger box leaves the form to the person', () => {
  for (const role of [
    'AXDateTimeArea',
    'AXSlider',
    'AXColorWell',
    'AXTextArea',
    'AXComboBox',
    'AXSecureTextField',
  ])
    assert.equal(
      beside([text('Nome', { value: 'Nair' }), { role, title: 'Data', value: '2' }]),
      undefined,
      role,
    )
})

test('a list goes with what it has chosen, and only one that says its name and that', () => {
  const list = (more: object) => ({
    role: 'AXPopUpButton',
    title: 'Quarto',
    label: 'Quarto',
    ...more,
  })
  const took = (label: string) => {
    const [open, item] = readWorkSteps([
      { action: 'click', role: 'AXPopUpButton', label: 'Quarto' },
      { action: 'click', role: 'AXMenuItem', label },
    ])!

    return [{ list: open!, item: item! }]
  }
  const room = list({ value: 'Solteiro' })

  assert.deepEqual(formWith([room])?.lists, [{ name: 'Quarto', chosen: 'Solteiro' }])
  assert.deepEqual(formWith([room], took(' solteiro '))?.lists.length, 1)
  // Another item, a list that is not there, or one of two with the same name.
  assert.equal(formWith([room], took('Casal')), null)
  assert.equal(formWith([], took('Solteiro')), null)
  assert.equal(formWith([room, room], took('Solteiro')), null)
  // A button that opens a menu says nothing of a choice, and a name of its own is what it shows.
  for (const one of [
    {},
    { value: ' ' },
    { value: 2 },
    { value: 'C', title: undefined, label: 'C' },
  ])
    assert.equal(formWith([list(one)]), null, JSON.stringify(one))
})

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A date in digits is read by the Agent as it is on the screen, and what only looks like one is not.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { aimFor } from './aim.ts'
import { redactAxLabel } from './decision-redaction.ts'
import { redactKeepingDates } from './readable-dates.ts'
import { redactKeepingReceipt } from './receipt-number.ts'
import { windowView } from './window-view.ts'

const YEAR = String(new Date().getFullYear())
const DATES = ['2027-01-02', '02/01/2027', '12/31/2027', '02.01.2027', '02-01-2027', '2027/1/2']

test('a date in digits stays in what the Agent reads', () => {
  for (const date of DATES)
    for (const text of [
      date,
      `Vence em ${date}.`,
      `Visita: ${date} 14:30`,
      `De ${date} a ${date}`,
    ]) {
      assert.equal(redactKeepingDates(text), text)
      assert.equal(redactKeepingReceipt(text), text)
    }
})

test('what is private stays covered, also next to a date', () => {
  for (const [text, hidden] of [
    ['Ligar 11 90000-0000 em 2027-01-02', /90000/u],
    ['+55 11 02-01-2027', /2027/u],
    ['(11) 02.01.2027', /2027/u],
    ['123.456.789-00 em 02/01/2027', /123|789/u],
    ['senha: 02/01/2027', /2027/u],
    ['Senha do Wi-Fi: 02/01/2027', /2027/u],
    ['Passwort\n02.01.2027', /2027/u],
    ['(11)02-01-2027', /2027/u],
    ['11  02-01-2027', /2027/u],
    ['https://lab.test/2027-01-02/a', /lab|2027/u],
    ['ana@lab.test 02/01/2027', /ana/u],
    ['10.20.2027.15', /2027/u],
    ['2027-13-45', /2027/u],
    ['\uE000 90000-0000', /90000/u],
  ] as const)
    assert.doesNotMatch(redactKeepingDates(text), hidden, text)
  assert.ok(redactKeepingDates('2027-01-02 '.repeat(60)).length <= 160)
})

test('a name that leaves this computer still has no date', () => {
  for (const date of DATES) assert.doesNotMatch(redactAxLabel(`Em ${date}`), /2027/u)
})

test('the day a person was born stays covered', () => {
  for (const said of [
    'Nascimento:',
    'Data de nascimento',
    'Date of birth',
    'DOB',
    'D.N.',
    'F. nac.',
    'Bday',
    'Geburtsdatum',
    'Né le',
    '生年月日',
    'Дата рождения',
  ])
    for (const text of [said + ' 02/01/1990', said + '\n02/01/1990', '02/01/1990 ' + said])
      assert.doesNotMatch(redactKeepingDates(text), /1990/u, text)
  assert.doesNotMatch(redactKeepingReceipt('02/01/1990', 'Data de nascimento'), /1990/u)
  assert.equal(
    redactKeepingDates('Nascimento: 02/01/1990\nCidade: Recife\nEntrega: 02/01/' + YEAR),
    'Nascimento: [redacted] Cidade: Recife Entrega: 02/01/' + YEAR,
  )
})

test('in a table of days of birth each row stays covered, and a day of this year does not', () => {
  const texts = [
    'Nome',
    'Nascimento',
    'Ana',
    '12/05/1990',
    'Bia',
    '03/08/1985',
    'Visita',
    '02/03/' + YEAR,
  ]
  const nodes = texts.map((label, index) => ({
    index,
    parent_index: null,
    depth: 0,
    role: 'AXStaticText',
    label,
  }))
  const view = (snapshot: object) =>
    windowView({ appName: 'Safari', windowTitle: 'Lista', nodes: [], ...snapshot } as never)
  const shown = [
    'Nome',
    'Nascimento',
    'Ana',
    '[redacted]',
    'Bia',
    '[redacted]',
    'Visita',
    texts.at(-1),
  ]

  assert.deepEqual(
    view({ nodes }).controls.map(({ label }) => label),
    shown,
  )
  assert.deepEqual(view({ pageText: texts }).pageText, shown)
  assert.doesNotMatch(
    redactKeepingDates('Nome; Nascimento\nAna; 12/05/1990\nBia; 03/08/1985'),
    /19/u,
  )
})

test('the row beside a button follows what the window speaks of, when shown and when pressed', () => {
  const people = [
    ['Ana', '12/05/1990'],
    ['Bia', '03/08/1985'],
  ]
  const nodes = people.flatMap(([name, day], at) => {
    const row = at * 3

    return [
      { index: row, parent_index: null, depth: 0, role: 'AXRow', label: '' },
      {
        index: row + 1,
        parent_index: row,
        depth: 1,
        role: 'AXStaticText',
        label: `${name} ${day}`,
      },
      { index: row + 2, parent_index: row, depth: 1, role: 'AXButton', label: 'Editar' },
    ]
  })
  const window = { appName: 'Safari', windowTitle: 'Lista', nodes }

  for (const said of [{ windowTitle: 'Aniversariantes' }, { pageText: ['Aniversariantes'] }]) {
    const snapshot = { ...window, ...said } as never
    const buttons = windowView(snapshot).controls.filter(({ role }) => role === 'AXButton')

    assert.deepEqual(
      buttons.map(({ label }) => label),
      ['Editar › Ana [redacted]', 'Editar › Bia [redacted]'],
    )
    for (const [at, { label }] of buttons.entries()) {
      const aim = aimFor(snapshot, 'AXButton', label)

      assert.ok(aim && aim !== 'many')
      assert.match(aim.row ?? '', new RegExp(people[at]![0]!, 'u'))
    }
  }
  assert.match(JSON.stringify(windowView(window as never)), /Editar › Ana 12\/05\/1990/u)
})

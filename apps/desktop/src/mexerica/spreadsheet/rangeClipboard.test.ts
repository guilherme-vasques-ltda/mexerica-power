import assert from 'node:assert/strict'
import { test } from 'node:test'

import { Window } from 'happy-dom'

import { spreadsheetRange } from './rangeClipboard.ts'

test('serializes the selected coordinates, blank cells and escaped, inert data', () => {
  const name = 'Quarter'
  const result = spreadsheetRange(
    {
      name,
      columns: 5,
      rows: [
        ['left', '-123', '=3+4', '', '<b>&'],
        ['left', '@SUM(5)', ' one\ntwo', '"q"', '+2'],
        ['left', ' \u200b=3+4', '-APP()', 'x\ty', ''],
      ],
    },
    { anchor: { row: 2, column: 4 }, focus: { row: 0, column: 1 } },
  )

  assert.ok(result)
  assert.equal(
    result.text,
    `-123\t'=3+4\t\t<b>&\n'@SUM(5)\t" one\ntwo"\t"""q"""\t+2\n' \u200b=3+4\t'-APP()\t"x\ty"\t`,
  )
  const document = new Window().document

  document.body.innerHTML = result.html
  assert.deepEqual(
    [...document.querySelectorAll('tr')].map((row) =>
      [...row.querySelectorAll('td')].map((cell) => cell.textContent),
    ),
    [
      ['-123', "'=3+4", '', '<b>&'],
      ["'@SUM(5)", ' one\ntwo', '"q"', '+2'],
      ["' \u200b=3+4", "'-APP()", 'x\ty', ''],
    ],
  )
  assert.equal(document.querySelector('b'), null)
})

test('bounds the copied text even when the range contains few cells', () => {
  const rows = Array.from({ length: 40 }, () => ['a'.repeat(32767)])

  assert.equal(
    spreadsheetRange(
      { name: 'Large', columns: 1, rows },
      { anchor: { row: 0, column: 0 }, focus: { row: 39, column: 0 } },
    ),
    null,
  )
})

test('a grouped decimal with a sign is copied as it is written', () => {
  const sheet = { name: 'a.csv', rows: [['-1.234,56', '-SUM(A1)']], columns: 2 }
  const range = spreadsheetRange(sheet, {
    anchor: { row: 0, column: 0 },
    focus: { row: 0, column: 1 },
  })

  assert.equal(range?.text, "-1.234,56\t'-SUM(A1)")
})

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { dateText, parseDate, parseTime, shiftDay } from './localDate.ts'

test('a date is written in the order of the app language, not of the system', () => {
  assert.equal(dateText('2026-12-17', 'pt-BR'), '17/12/2026')
  assert.equal(dateText('2026-12-17', 'en'), '12/17/2026')
  assert.equal(dateText('2026-12-17', 'th'), '17/12/2026')
  assert.equal(dateText('', 'pt-BR'), '')
})

test('every app language reads back the date it wrote', () => {
  for (const locale of ['en', 'pt-BR', 'es', 'fr', 'id', 'ja', 'ko', 'th', 'zh-CN', 'zh-TW'])
    for (const iso of ['2026-12-17', '2028-02-29', '2027-01-03'])
      assert.equal(parseDate(dateText(iso, locale), locale, 2026, true), iso, locale)
})

test('a typed date follows the language order and accepts a short form only when finished', () => {
  assert.equal(parseDate('3/2/2027', 'pt-BR', 2026), '2027-02-03')
  assert.equal(parseDate('3/2/2027', 'en', 2026), '2027-03-02')
  assert.equal(parseDate('17/12', 'pt-BR', 2026), '2026-12-17')
  assert.equal(parseDate('17.12.26', 'pt-BR', 2026), '2026-12-17')
  assert.equal(parseDate('17/12/20', 'pt-BR', 2026, true), null)
  assert.equal(parseDate('17/12', 'pt-BR', 2026, true), null)
})

test('impossible or unreadable dates are refused', () => {
  for (const text of ['31/02/2027', '29/02/2027', '00/01/2027', '12/13/2027', 'amanhã', '17', ''])
    assert.equal(parseDate(text, 'pt-BR', 2026), null, text)
  assert.equal(parseDate('29/02/2028', 'pt-BR', 2026), '2028-02-29')
})

test('a day shift crosses months and years', () => {
  assert.equal(shiftDay('2026-12-31', 1), '2027-01-01')
  assert.equal(shiftDay('2027-03-01', -1), '2027-02-28')
})

test('time is read in 24 hours, with the usual short forms', () => {
  assert.equal(parseTime('16:30'), '16:30')
  assert.equal(parseTime('16h30'), '16:30')
  assert.equal(parseTime('1630'), '16:30')
  assert.equal(parseTime('9'), '09:00')
  assert.equal(parseTime('9h'), '09:00')
  assert.equal(parseTime('4:30 pm'), '16:30')
  assert.equal(parseTime('12 am'), '00:00')
  for (const text of ['24:00', '12:60', '13 pm', 'meio-dia', ''])
    assert.equal(parseTime(text), null, text)
})

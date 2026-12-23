import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { LOCALES } from '../../i18n/languages.ts'

import { readQuickDate } from './quickDate.ts'

import type { Locale } from '../../i18n/languages'

const ZONE = 'America/Sao_Paulo'
const THURSDAY = '2026-12-24T10:00:00-03:00'

function read(text: string, locale: Locale = 'pt-BR', at = THURSDAY, zone = ZONE) {
  const found = readQuickDate(text, new Date(at), locale, zone)

  if (!found) return null
  const time = 'time' in found.due ? ` ${found.due.time}` : ''

  return `${found.title} | ${found.due.date}${time}`
}

const TODAY = '2026-12-24'
const TOMORROW = '2026-12-25'
const FRIDAY = '2026-12-25'

const LANGUAGES: Record<Locale, readonly [today: string, tomorrow: string, friday: string]> = {
  en: ['Report today', 'Report tomorrow', 'Report on Friday at 15:00'],
  'pt-BR': ['Relatório hoje', 'Relatório amanha', 'Relatório na sexta às 15h'],
  'pt-PT': ['Relatório hoje', 'Relatório amanhã', 'Relatório na sexta-feira às 15h'],
  es: ['Informe hoy', 'Informe mañana', 'Informe el viernes a las 15:00'],
  'es-AR': ['Informe hoy', 'Informe manana', 'Informe el viernes a las 15hs'],
  fr: ['Rapport aujourd’hui', 'Rapport demain', 'Rapport vendredi à 15h'],
  it: ['Relazione oggi', 'Relazione domani', 'Relazione venerdì alle 15:00'],
  de: ['Bericht heute', 'Bericht morgen', 'Bericht am Freitag um 15 Uhr'],
  pl: ['Raport dziś', 'Raport jutro', 'Raport w piątek o 15:00'],
  ru: ['Отчёт сегодня', 'Отчёт завтра', 'Отчёт в пятницу в 15:00'],
  uk: ['Звіт сьогодні', 'Звіт завтра', 'Звіт у п’ятницю о 15:00'],
  id: ['Laporan hari ini', 'Laporan besok', 'Laporan hari Jumat jam 15.00'],
  ja: ['報告書 今日', '報告書 明日', '報告書 金曜日の15時に'],
  ko: ['보고서 오늘', '보고서 내일', '보고서 금요일 오후 3시에'],
  th: ['รายงาน วันนี้', 'รายงาน พรุ่งนี้', 'รายงาน วันศุกร์ 15:00 น.'],
  'zh-CN': ['报告 今天', '报告 明天', '报告 周五下午3点'],
  'zh-TW': ['報告 今天', '報告 明天', '報告 週五下午3點'],
  hi: ['रिपोर्ट आज', 'रिपोर्ट कल', 'रिपोर्ट शुक्रवार को १५:०० बजे'],
  bn: ['রিপোর্ট আজ', 'রিপোর্ট আগামীকাল', 'রিপোর্ট শুক্রবার বিকাল ৩টায়'],
  ur: ['رپورٹ آج', 'رپورٹ کل', 'رپورٹ جمعہ کو 15:00 بجے'],
  gn: ['Marandu ko árape', 'Marandu ko’ẽrõ', 'Marandu arapoteĩ 15h'],
}

test('today, tomorrow and a week day with its hour are read in the 21 languages', () => {
  assert.equal(Object.keys(LANGUAGES).length, LOCALES.length)
  for (const { code } of LOCALES) {
    const [today, tomorrow, friday] = LANGUAGES[code]
    const title = today.split(' ')[0]

    assert.equal(read(today, code), `${title} | ${TODAY}`, code)
    assert.equal(read(tomorrow, code), `${title} | ${TOMORROW}`, code)
    assert.equal(read(friday, code), `${title} | ${FRIDAY} 15:00`, code)
  }
})

test('the example in the empty field is read as tomorrow at 15:00 in every language', () => {
  const example = 'Quick task, for example: Call Ana tomorrow 15:00. Enter saves it to the Inbox.'

  for (const { code } of LOCALES) {
    const file = new URL(`../../i18n/locales/${code}.json`, import.meta.url)
    const messages = (
      code === 'en' ? { [example]: example } : JSON.parse(readFileSync(file, 'utf8'))
    ) as Record<string, string>

    assert.match(read(messages[example] ?? '', code) ?? '', / \| 2026-12-25 15:00$/u, code)
  }
})

test('languages without spaces find the day inside the sentence', () => {
  assert.equal(read('明日までにレポート', 'ja'), `レポート | ${TOMORROW}`)
  assert.equal(read('明天下午3点开会', 'zh-CN'), `开会 | ${TOMORROW} 15:00`)
  assert.equal(read('พรุ่งนี้ซื้อของ', 'th'), `ซื้อของ | ${TOMORROW}`)
  assert.equal(read('3時間勉強', 'ja'), null)
  assert.equal(read('毎週金曜日', 'ja'), null)
  assert.equal(read('下周五15:00', 'zh-CN'), null)
})

test('a week day is always the next one', () => {
  const text = 'Ligar sexta'

  assert.equal(read(text), `Ligar | ${FRIDAY}`)
  assert.equal(read(text, 'pt-BR', '2026-12-25T10:00:00-03:00'), 'Ligar | 2027-01-01')
  assert.equal(read(text, 'pt-BR', '2026-12-26T10:00:00-03:00'), 'Ligar | 2027-01-01')
})

test('an hour alone is today, or tomorrow once it has passed', () => {
  assert.equal(read('Reunião 11h'), `Reunião | ${TODAY} 11:00`)
  assert.equal(read('Reunião às 10h'), `Reunião | ${TOMORROW} 10:00`)
  assert.equal(read('Reunião 9h'), `Reunião | ${TOMORROW} 09:00`)
  assert.equal(read('Reunião hoje 9h'), `Reunião | ${TODAY} 09:00`)
  assert.equal(read('Dentist 3:30 pm', 'en'), `Dentist | ${TODAY} 15:30`)
  assert.equal(read('Lunch 12 pm', 'en'), `Lunch | ${TODAY} 12:00`)
})

test('the day follows the given time zone across midnight, months and leap years', () => {
  const night = '2026-12-31T23:30:00-03:00'

  assert.equal(read('Ligar amanhã', 'pt-BR', night), 'Ligar | 2027-01-01')
  assert.equal(read('Ligar amanhã', 'pt-BR', night, 'Asia/Tokyo'), 'Ligar | 2027-01-02')
  assert.equal(read('Ligar 8h', 'pt-BR', night), 'Ligar | 2027-01-01 08:00')
  assert.equal(read('Ligar amanhã', 'pt-BR', '2028-02-28T12:00:00-03:00'), 'Ligar | 2028-02-29')
  assert.equal(read('Ligar amanhã', 'pt-BR', '2027-02-28T12:00:00-03:00'), 'Ligar | 2027-03-01')
})

test('the title loses only the date and its linking words', () => {
  assert.equal(read('Hoje ligar para Ana às 15h'), `ligar para Ana | ${TODAY} 15:00`)
  assert.equal(read('Reunião 15h de sexta'), `Reunião | ${FRIDAY} 15:00`)
  assert.equal(read('Pagar depois de amanhã'), 'Pagar | 2026-12-26')
  assert.equal(read('Emitir segunda via amanhã'), `Emitir segunda via | ${TOMORROW}`)
  assert.equal(read('amanhã às 3h da tarde'), `amanhã às 3h da tarde | ${TOMORROW} 15:00`)
  assert.equal(read('sexta 15h'), `sexta 15h | ${FRIDAY} 15:00`)
  assert.equal(read(`${'a'.repeat(292)} amanhã`), `${'a'.repeat(292)} | ${TOMORROW}`)
})

test('short week days count only beside an hour', () => {
  assert.equal(read('Dentista sex 15h'), `Dentista | ${FRIDAY} 15:00`)
  assert.equal(read('Call mom sun 3pm', 'en'), 'Call mom | 2026-12-27 15:00')
  assert.equal(read('Buy sun cream', 'en'), null)
  assert.equal(read('Dentista sex'), null)
})

test('in doubt, no date', () => {
  for (const text of [
    '',
    'Comprar 15 laranjas',
    'Livro Sexta-feira 13',
    'Emitir segunda via',
    'Ligar sexta às 15',
    'Estudar 2h',
    'Curso de 20h',
    'Jogo 24h',
    'Tomar vitamina a cada 8h',
    'Aula toda sexta 15h',
    'Aula próxima sexta',
    'Aula sexta que vem 15h',
    'Reunião 20/12 15h',
    'Reunião dia 15 às 15h',
    'Reunião 25 de dezembro 15h',
    'Reunião sexta das 15h às 16h',
    'Viajar hoje ou amanhã',
  ])
    assert.equal(read(text), null, text)
  assert.equal(read('Correr por la mañana', 'es'), null)
  assert.equal(read('Guten Morgen Karte', 'de'), null)
  assert.equal(read('Rapat 2 minggu', 'id'), null)
  assert.equal(read('Meeting in 3 days 15:00', 'en'), null)
})

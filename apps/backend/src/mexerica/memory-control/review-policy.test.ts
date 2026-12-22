import { expect, test } from 'bun:test'

import { meaningWords, sameMeaning } from './review-policy'

test('finds every listed word in Portuguese and English', () => {
  const portuguese =
    'não,nunca,jamais,nem,sem,nenhum,nenhuma,nada,exceto,salvo,só,somente,apenas,a menos que'
  const english = "not,no,never,none,neither,nor,without,cannot,except,unless,only,don't,don’t"

  for (const word of [...portuguese.split(','), ...english.split(',')]) {
    expect({ word, size: meaningWords(`Envie ${word} hoje`).size }).toEqual({ word, size: 1 })
    expect(sameMeaning(`Envie ${word} hoje`, 'Envie hoje')).toBe(false)
  }
})

test('ignores accents, Unicode form, case and spacing', () => {
  expect(sameMeaning('Não envie', 'nao envie')).toBe(true)
  expect(sameMeaning('Não envie'.normalize('NFD'), 'NÃO ENVIE'.normalize('NFC'))).toBe(true)
  expect(sameMeaning('Envie, a menos que chova', 'Envie, A  MENOS\nQUE chova')).toBe(true)
})

test('reads every English contraction of not the same way', () => {
  for (const text of ["Don't send it", 'DON’T send it', 'Cannot send it', "I can't send it"]) {
    expect(sameMeaning(text, 'Do not send it')).toBe(true)
    expect(sameMeaning(text, 'Do send it')).toBe(false)
  }
})

test('matches whole words only and compares sets, not counts', () => {
  expect([...meaningWords('Anote a semana, o nome, a nota e o sofá; know another note')]).toEqual(
    [],
  )
  expect([...meaningWords('Envie menos que ontem')]).toEqual([])
  expect(sameMeaning('Não envie e não apague', 'Não envie nem apague')).toBe(false)
  expect(sameMeaning('Não envie e não apague', 'Não apague')).toBe(true)
  expect(sameMeaning('Prefiro café', 'Eu prefiro café')).toBe(true)
})

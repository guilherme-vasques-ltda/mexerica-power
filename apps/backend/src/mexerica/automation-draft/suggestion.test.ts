// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'

import { automationDraftFromAnswer } from './suggestion'

const request = {
  locale: 'pt-BR',
  goal: 'Conferir os pedidos toda segunda às 9h. Avisar só se houver atraso.',
}

test('a partial draft can give Friday and conditional instructions without choosing a destination', () => {
  const proposed = { days: [5], instructions: 'Notify only if there are overdue orders.' }

  expect(automationDraftFromAnswer(JSON.stringify(proposed), { ...request, locale: 'en' })).toEqual(
    proposed,
  )
})

test('uses the explicitly requested Monday instead of the model’s Tuesday', () => {
  const proposed = {
    name: 'Conferir pedidos',
    days: [2],
    hour: 9,
    minute: 0,
    instructions: 'Conferir os pedidos e avisar só se houver atraso.',
  }

  expect(automationDraftFromAnswer(JSON.stringify(proposed), request)).toEqual({
    ...proposed,
    days: [1],
  })
})

test.each([
  ['Todo domingo às 8h', 0],
  ['Organizar os pedidos toda terça-feira às 08:30.', 2],
  ['Conferir pedidos toda quarta às 9h15', 3],
  ['Verificar remessas toda quinta às 17:00', 4],
  ['Toda SEXTA-FEIRA às 23h', 5],
  ['Todo sábado à 1h', 6],
])('keeps the weekday in %s', (goal, day) => {
  const proposed = { days: [1], hour: 9, minute: 0 }

  expect(automationDraftFromAnswer(JSON.stringify(proposed), { ...request, goal })).toEqual({
    ...proposed,
    days: [day],
  })
})

test.each([
  'Conferir os pedidos toda segunda às 9h. Também nos fins de semana.',
  'Conferir os pedidos toda segunda às 9h. Corrigindo: todos os dias úteis.',
  'Conferir os pedidos toda segunda.',
  'Conferir os pedidos na segunda às 9h.',
  'Conferir os pedidos toda segunda às 28h.',
  'Conferir os pedidos toda segunda às 9h até as 12h.',
  'Conferir os pedidos de segunda a sexta às 9h.',
  'Conferir os pedidos toda segunda ou terça às 9h.',
  'Conferir os pedidos toda segunda às 9h ou às 11h.',
  'Conferir os pedidos toda segunda às 9h. Às 11h também.',
  'Conferir os pedidos toda segunda às 9h. Exceto em feriados.',
  'Conferir os pedidos toda segunda às 9h, exceto se já estiverem prontos.',
  'Não conferir os pedidos toda segunda às 9h.',
  'Considerar se vale conferir pedidos toda segunda às 9h.',
  'Conferir os pedidos toda segunda às 9h se alguém estiver no escritório.',
  'Conferir os pedidos toda segunda às 9h?',
  'Conferir os pedidos toda segunda alternada às 9h.',
  'Conferir os pedidos toda segunda às 9h. Fazer de quinze em quinze dias.',
])('leaves the model suggestion alone for %s', (goal) => {
  const proposed = { days: [2], instructions: 'Conferir os pedidos.' }

  expect(automationDraftFromAnswer(JSON.stringify(proposed), { ...request, goal })).toEqual(
    proposed,
  )
})

test('does not add a weekday when the model left it out', () => {
  const proposed = { instructions: 'Conferir os pedidos.' }

  expect(automationDraftFromAnswer(JSON.stringify(proposed), request)).toEqual(proposed)
})

test.each([
  '{"hour":26,"minute":0}',
  '{"hour":1}',
  '{"days":[7]}',
  '{"enabled":true}',
  '{"sessionId":"other"}',
  '{}',
  'not JSON',
])('rejects an unusable draft %s', (answer) => {
  expect(automationDraftFromAnswer(answer, request)).toBeNull()
})

test('does not collapse a multi-day suggestion into a single day', () => {
  const proposed = { days: [0, 1, 6] }

  expect(automationDraftFromAnswer(JSON.stringify(proposed), request)).toEqual(proposed)
})

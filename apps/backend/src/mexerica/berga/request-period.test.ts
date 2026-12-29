import { expect, test } from 'bun:test'

import { recoverPeriod } from './request-period'

import type { InputRequest } from '@/lib/agent/db/pending-decision'

const card: InputRequest = {
  id: 'test',
  status: 'open',
  askedAt: new Date(),
  category: 'preference',
  question: 'Quais meses devo comparar?',
}

test('preserves the literal month pair and requires compatible choices', () => {
  const text = 'Por favor, compare Abril e Julho!'

  expect(recoverPeriod(text, card)).toEqual({ text: 'Abril e Julho' })
  expect(recoverPeriod(text, { ...card, options: ['abril e julho', 'abril e agosto'] })).toEqual({
    choices: ['abril e julho'],
  })
  expect(
    recoverPeriod(text, { ...card, options: ['abril', 'agosto', 'julho'], multiSelect: true }),
  ).toEqual({ choices: ['abril', 'julho'] })
  expect(recoverPeriod(text, { ...card, options: ['abril', 'julho'] })).toBeUndefined()
  expect(
    recoverPeriod(text, { ...card, options: ['abril', 'agosto'], multiSelect: true }),
  ).toBeUndefined()
})

test('a period pair does not stand in for approving, sharing or deciding alternative periods', () => {
  const source = 'Compare abril e julho.'

  for (const body of [
    'Aprovar o pagamento primeiro.',
    'Enviar estes dados ao cliente.',
    'A outra opção é maio e junho.',
    'Senha do acesso: nunca escreva aqui.',
  ])
    expect(recoverPeriod(source, { ...card, body })).toBeUndefined()
  for (const text of [
    'Não compare abril e julho.',
    'Compare abril e julho, se o cliente deixar.',
    'Compare abril e julho. Use o trimestre se faltar alguma informação.',
    '“Compare abril e julho.”',
    'Compare abril e julho de 2026.',
    'Compare abril a julho.',
  ])
    expect(recoverPeriod(text, card)).toBeUndefined()
})

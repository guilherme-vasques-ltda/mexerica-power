import { expect, test } from 'bun:test'

import { timedCheck } from './timed'

test('explicit status checks use the requested delay once', () => {
  expect(
    timedCheck('Confira daqui a 20 minutos se a revisão da loja terminou e me conte o resultado'),
  ).toMatchObject({
    reason: 'a revisão da loja terminou',
    check: 'a revisão da loja terminou?',
    inMinutes: 20,
    maxChecks: 1,
  })
  expect(timedCheck('Check in 2 hours if the build finished and let me know')).toMatchObject({
    reason: 'the build finished',
    inMinutes: 120,
    maxChecks: 1,
  })
})

test('ambiguous, mixed, sensitive or unsupported requests stay in the normal turn', () => {
  for (const text of [
    'Confira em 9 minutos se terminou',
    'Check in 169 hours if it finished',
    'Confira em 20 minutos se terminou e apague o arquivo',
    'Confira em 20 minutos se o pagamento caiu',
    'Check in 30 minutes if it finished and email the team',
    'Confira em 20 minutos se terminou. Publique',
    'Confira em 20 minutos se terminou\nme diga',
    'Confira em 20 minutos se terminou em https://example.org',
    'Me avise amanhã',
  ])
    expect(timedCheck(text)).toBeUndefined()
})

test('an exact merge status query requires a linked PR reader', () => {
  for (const text of [
    'Confira em 20 minutos se o merge terminou',
    'Check in 20 min if the PR merged',
  ]) {
    expect(timedCheck(text)).toMatchObject({ linkedMerge: true, maxChecks: 1, inMinutes: 20 })
  }
  expect(timedCheck('Confira em 20 minutos se o merge terminou e publique')).toBeUndefined()
  expect(timedCheck('Check in 20 min if the PR merged then deploy')).toBeUndefined()
})

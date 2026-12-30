import { expect, test } from 'bun:test'

import {
  UNRESOLVED_RECALL_SUBJECT,
  namedRecallSubject,
  recallFollowUpWords,
  subjectFromTurn,
} from './memory-recall-language'

test('keeps typed full names and safe declarations', () => {
  const cases = [
    ['Vamos falar da campanha Aurora Norte.', 'campanha aurora norte'],
    ['Sobre o cliente Mar Azul, preciso mudar a proposta.', 'cliente mar azul'],
    ['Qual é o prazo do projeto Café do Porto?', 'projeto café do porto'],
    ['Sobre o projeto São Paulo 2027.', 'projeto são paulo 2027'],
    ['E quem aprova o projeto Serra Nova?', 'projeto serra nova'],
    ['Me diga quem aprova o cliente Mar Azul?', 'cliente mar azul'],
    ['Quem aprova o cliente Mar Azul', 'cliente mar azul'],
    ['Me diga o responsável do projeto Atlas', 'projeto atlas'],
  ] as const

  for (const [text, subject] of cases) {
    expect(subjectFromTurn(text)).toBe(subject)
  }
})

test('ambiguous or truncated names and topic changes never supply a scope', () => {
  const ambiguous = [
    'Sobre o cliente ACME Brasil (unidade Sul).',
    'Sobre o cliente Lótus S.A.',
    'Vamos falar do projeto Solar 2.0.',
    'Estamos falando do projeto Norte. Agora passamos para Sul.',
    'Sobre o projeto Aurora. Esquece, mudou.',
    'Sobre a campanha Sul: agora é outra.',
    'Vamos falar do cliente Mar Azul ou do cliente Mar Azul Norte.',
    'Sobre o cliente Mar Azul regional.',
    'Sobre a campanha Aurora / Sol.',
    'Sobre a campanha Aurora e da Sol.',
    'A campanha Aurora foi substituída pela Sol.',
    'Sobre a campanha Aurora, ou melhor, Sol.',
  ]

  for (const text of ambiguous) expect(subjectFromTurn(text)).toBe(UNRESOLVED_RECALL_SUBJECT)
  for (const text of ambiguous) expect(namedRecallSubject(text)).toBe(UNRESOLVED_RECALL_SUBJECT)
  for (const text of [
    'Não use a campanha Aurora.',
    'A Ana disse «projeto Aurora».',
    'Obrigado, cliente Aurora.',
  ])
    expect(subjectFromTurn(text)).toBeUndefined()
})

test('distinguishes natural follow-ups from a negation or a change of topic', () => {
  for (const question of [
    'E qual é a data de entrega?',
    'Quem é a responsável?',
    'Tá, e quem assina?',
    'E quem aprova mesmo?',
    'Quanto temos de verba?',
    'Quem cuida disso?',
    'Qual o valor previsto?',
    'E o prazo?',
    'E quem libera?',
  ])
    expect(recallFollowUpWords(question)).toBeDefined()

  for (const question of [
    'Quem aprova para a outra?',
    'Não, quem aprova?',
    'E o orçamento da Sol?',
  ])
    expect(recallFollowUpWords(question)).toBeUndefined()
})

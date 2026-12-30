import { expect, test } from 'bun:test'

import {
  UNRESOLVED_RECALL_SUBJECT,
  followUpSubjectKind,
  namedRecallSubject,
  recallFollowUpWords,
  recallQuestionWords,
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
    'Sobre a campanha Aurora Norte, Sol Sul.',
    'Sobre a campanha aurora norte, sol sul.',
    'Sobre a campanha aurora norte ou a campanha sol sul.',
    'Sobre a campanha aurora norte / sol sul.',
    'Sobre o projeto café do.',
    'Qual é o prazo do projeto café?',
    'Qual é o prazo do projeto café do porto (unidade sul)?',
  ]

  for (const text of ambiguous) expect(subjectFromTurn(text)).toBe(UNRESOLVED_RECALL_SUBJECT)
  for (const text of ambiguous) expect(namedRecallSubject(text)).toBe(UNRESOLVED_RECALL_SUBJECT)
  for (const text of [
    'Não use a campanha Aurora.',
    'Não use a campanha aurora norte.',
    'A Ana disse «projeto Aurora».',
    'A Ana disse «projeto aurora norte».',
    'Obrigado, cliente Aurora.',
    'Qual é o prazo do projeto em andamento?',
    'Quero falar da campanha atual.',
    'O cliente aprova a entrega.',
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
    'Quem toca a outra parte?',
    'Me lembra quem não bate o martelo?',
    'E quanto a gente pode gastar nesse outro projeto?',
  ])
    expect(recallFollowUpWords(question)).toBeUndefined()
})

test('matches compound names across sentence case in questions and facts', () => {
  const facts = [
    'Na campanha Horizonte Norte, quem aprova é Beatriz.',
    'Na campanha Horizonte Norte, Quem aprova é Beatriz.',
    'Na campanha horizonte norte, quem aprova é Beatriz.',
    'Na campanha horizonte norte, Quem aprova é Beatriz.',
    'Na campanha horizonte norte, O responsável é Tiago.',
    'Na campanha horizonte norte, A verba é de mil reais.',
    'Na campanha horizonte norte, O prazo é sexta-feira.',
    'Na campanha horizonte norte, o prazo final é sexta.',
  ]
  const questions = [
    'Quem aprova a campanha Horizonte Norte?',
    'Quem aprova a campanha horizonte norte?',
    'Na campanha Horizonte Norte, Quem aprova?',
    'Na campanha horizonte norte, Quem aprova?',
    'Vamos falar da campanha horizonte norte.',
  ]

  for (const fact of facts) expect(namedRecallSubject(fact)).toBe('campanha horizonte norte')
  for (const question of questions)
    expect(subjectFromTurn(question)).toBe('campanha horizonte norte')
  expect(namedRecallSubject('Projeto café do porto 2027')).toBe('projeto café do porto 2027')
  expect(namedRecallSubject('Campanha horizonte norte sul')).toBe('campanha horizonte norte sul')
  expect(namedRecallSubject('Campanha norte horizonte')).toBe('campanha norte horizonte')
  expect(subjectFromTurn('Sobre o projeto são paulo 2027.')).toBe('projeto são paulo 2027')
  expect(subjectFromTurn('Quem aprova a campanha são joão?')).toBe('campanha são joão')
  expect(subjectFromTurn('projeto serra nova')).toBe('projeto serra nova')
})

test('classifies short workplace questions by the detail requested', () => {
  const cases = [
    ['aprova', 'E quem aprova?'],
    ['prazo', 'E o prazo?'],
    ['orçamento', 'Quanto temos de verba?'],
    ['responsável', 'Quem é o responsável?'],
    ['prazo', 'Qual é o prazo desse projeto?'],
    ['aprova', 'Quem dá o aval?'],
    ['prazo', 'Até quando precisamos entregar?'],
    ['aprova', 'Me lembra quem bate o martelo?'],
    ['responsável', 'Quem toca isso?'],
    ['orçamento', 'Qual o orçamento disponível?'],
    ['prazo', 'Qual é a data de entrega?'],
    ['orçamento', 'E a verba?'],
    ['aprova', 'E quem assina?'],
    ['responsável', 'E quem cuida disso?'],
    ['aprova', 'Quem é que aprova?'],
    ['aprova', 'Pode me dizer quem vai aprovar?'],
    ['prazo', 'E até quando?'],
    ['responsável', 'Quem ficou com essa parte?'],
    ['orçamento', 'Qual é o valor previsto?'],
    ['aprova', 'Quem autoriza isso?'],
    ['prazo', 'Quando temos que entregar?'],
    ['aprova', 'E quem dá a palavra final?'],
    ['responsável', 'Quem é o dono dessa entrega?'],
    ['orçamento', 'Quanto a gente pode gastar?'],
    ['prazo', 'E a data limite?'],
  ] as const

  for (const [word, question] of cases) expect(recallFollowUpWords(question)?.[0]).toBe(word)
  expect(followUpSubjectKind('Qual é o prazo desse projeto?')).toBe('projeto')
})

test('reads the same details when an explicit name appears before or after the question', () => {
  const cases = [
    ['aprova', 'E na campanha Horizonte Sul, quem aprova?', 'campanha horizonte sul'],
    ['aprova', 'E na campanha horizonte oeste, Quem aprova?', 'campanha horizonte oeste'],
    ['aprova', 'Quem aprova a campanha horizonte norte?', 'campanha horizonte norte'],
    ['aprova', 'Quem aprova a campanha Horizonte?', 'campanha horizonte'],
    ['prazo', 'E o prazo da campanha horizonte sul?', 'campanha horizonte sul'],
    ['orçamento', 'E o orçamento da campanha horizonte sul?', 'campanha horizonte sul'],
    ['responsável', 'Quem toca a campanha horizonte norte?', 'campanha horizonte norte'],
    ['aprova', 'Na campanha horizonte norte, Quem dá a palavra final?', 'campanha horizonte norte'],
  ] as const

  for (const [word, question, subject] of cases) {
    expect(subjectFromTurn(question)).toBe(subject)
    expect(recallFollowUpWords(question)).toBeUndefined()
    expect(recallQuestionWords(question, subject)?.[0]).toBe(word)
  }
  const ambiguous = 'Quem aprova a campanha horizonte norte e a campanha horizonte sul?'

  expect(subjectFromTurn(ambiguous)).toBe(UNRESOLVED_RECALL_SUBJECT)
  expect(recallQuestionWords(ambiguous, UNRESOLVED_RECALL_SUBJECT)).toBeUndefined()
})

test('includes inflected terms that can appear in facts about the requested aspect', () => {
  expect(recallQuestionWords('Quem dá o aval?')).toEqual(
    expect.arrayContaining(['aprovar', 'autorizar', 'validar', 'assinar', 'liberar']),
  )
  expect(recallQuestionWords('Quanto a gente pode gastar?')).toEqual(
    expect.arrayContaining(['custar', 'reservado']),
  )
  expect(recallQuestionWords('Quem toca isso?')).toContain('cuidar')
})

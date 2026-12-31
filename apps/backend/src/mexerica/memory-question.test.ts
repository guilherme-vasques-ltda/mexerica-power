import { expect, test } from 'bun:test'

import { relevantToQuestion } from './automatic-context'
import { bestAnswers, implicitTerms } from './memory-evidence'
import {
  directQuestion,
  factQuery,
  focusedResults,
  personalQuestion,
  questionGroups,
  ticketCodes,
  ticketMention,
} from './memory-question'
import { notebookQuestion } from './notebooks/question'

const select = (query: string, ...texts: string[]) => focusedResults(query, texts, (text) => text)

test('the same client can have several decisions, but only one answers the question', () => {
  const client = 'Luísa cuida da loja Lago Azul.'
  const budget = 'A verba da loja Lago Azul é de 900 reais.'

  expect(
    select(
      'Quem é responsável pela loja Lago Azul?',
      budget,
      client,
      'Lia cuida da loja Lago Verde.',
    ),
  ).toEqual([client])
  expect(select('Qual é o orçamento da loja Lago Azul?', client, budget)).toEqual([budget])
  expect(select('Quem cuida da loja Lago Sul?', client)).toEqual([])
})

test('an explicit reference keeps the whole identifier, without confusing a suffix, version or prefix', () => {
  expect(
    select('Qual o status do TR-25?', 'TR-251', 'XTR-25', 'TR-25.1', 'TR-25-A', 'Entregue tr-25.'),
  ).toEqual(['Entregue tr-25.'])
  expect(select('Status TR-25, prazo tr-25?', 'TR-251', 'TR-25')).toEqual(['TR-25'])
  expect(notebookQuestion('Como ficou o chamado TR-25?')).toEqual({ words: { $all: ['tr', '25'] } })
})

test('no broad retry on negation, code, empty intent, long input or exact syntax', () => {
  for (const query of [
    'Quem não assina?',
    'sem aprovação',
    'Which is not approved?',
    'oi',
    'a do em',
    '/abrir',
    '"Aurora Norte"',
    'src/test.ts',
    'ID-32',
    `${'qual '.repeat(25)}tema`,
  ]) {
    expect(notebookQuestion(query)).toBeUndefined()
  }
})

test('fallback has a separate required group for each qualifier and keeps multi-word synonyms together', () => {
  const groups = questionGroups('Quando fazemos backup da filial Oeste?')

  expect(groups).toHaveLength(3)
  expect(groups[0]).toContainEqual(['copias', 'de', 'seguranca'])
  expect(groups[1]).toEqual([['filial']])
  expect(groups[2]).toEqual([['oeste']])
})

test('an unrelated semantic result is not needed when all groups match, and ties stay stable', () => {
  expect(
    select(
      'reunião técnica',
      'reunião geral',
      'meeting técnica',
      'reuniões técnicas',
      'reunião técnica',
    ),
  ).toEqual(['meeting técnica', 'reunião técnica'])
  expect(select('reunião', 'encontro', 'reunião')).toEqual(['encontro', 'reunião'])
})

test('only a standalone no-action suffix is outside the retrieval question', () => {
  expect(factQuery('Quem não aprova reembolsos? Não faça nada.')).toBe(
    'Quem não aprova reembolsos?',
  )
  expect(factQuery('Who approves it? Take no action!')).toBe('Who approves it?')
  for (const text of [
    'A regra é não executar nada?',
    'Quem aprova? Não execute nada sem a Lia.',
    'Quem aprova? Não consulte a memória.',
    'Não execute nada.',
    'O que significa "Não execute nada."?',
  ])
    expect(factQuery(text)).toBe(text)
})

test('personal lookup treats version dots as literal and keeps the suffix', () => {
  expect(select('XP-87.4', 'XP-87.40', 'XP-87X4', 'xp-87.4', 'XP-87.4-A')).toEqual(['xp-87.4'])
  expect(select('XP-87-A', 'XP-87', 'XP-87-AB', 'XP-87-A.')).toEqual(['XP-87-A.'])
})

test('a standalone uncertainty instruction does not become a topic', () => {
  expect(factQuery('Qual meu filme preferido? Se não souber, não invente.')).toBe(
    'Qual meu filme preferido?',
  )
  expect(factQuery('Qual filme não assisti?')).toBe('Qual filme não assisti?')
})

test('personal questions keep the subject across a short introduction in both search paths', () => {
  for (const [query, answer, distractor] of [
    [
      'Preciso alterar uma reserva na Acácia. Com quem falo?',
      'Lia cuida das reservas na Acácia.',
      'Falo com quem cuida da reserva na Orquídea.',
    ],
    [
      'Se eu mantiver a rotina, o que faço no intervalo da pintura?',
      'Na aula de pintura sempre leio durante as pausas.',
      'Eu faço as compras aos domingos.',
    ],
    [
      'Como envio uma mensagem para um cliente?',
      'As mensagens para clientes vão por email.',
      'O cliente gosta de café.',
    ],
    [
      'Como começo um comunicado para uma turma?',
      'Abro os comunicados para turmas com uma saudação.',
      'A turma fica no prédio ao lado.',
    ],
    [
      'Qual era meu papel no início da carreira?',
      'Meu primeiro emprego foi na recepção.',
      'O papel da impressora acabou.',
    ],
  ] as const) {
    const { groups } = personalQuestion(query)
    const accepts = relevantToQuestion(query)
    const records = [distractor, answer].filter(accepts)
    const rows = records.map((text) => ({ text, matchedBy: 'text' }))

    expect(groups.length).toBeGreaterThan(0)
    expect(focusedResults(query, records, (text) => text, groups)[0]).toBe(answer)
    expect(bestAnswers(groups, rows, (row) => row.text)[0]?.text).toBe(answer)
  }
})

test('query alternatives share one rank and never expand names, code or negative questions', () => {
  const { groups, extra } = personalQuestion('Como mando uma mensagem para um aluno da Lagoa?')

  expect(extra).toEqual(['mensagens', 'alunos'])
  expect(groups).toContainEqual([['mensagem'], ['mensagens']])
  expect(personalQuestion('Quais as datas das viagens?').extra).toContain('viagem')
  for (const query of [
    'Quem não enviou a mensagem?',
    'Qual o status de AB-45?',
    'Como salvo "o resumo"?',
    'Como edito o arquivo src/file?',
  ]) {
    expect(personalQuestion(query)).toEqual({ groups: [], extra: [] })
  }
})

test('composite ticket searches require every segment even when the year differs', () => {
  const full = 'DOC-R72/2026'
  const refs = [full + '0', 'DOC-R72/2025', full, 'DOC-R72/2026/A', 'XDOC-R72/2026']
  const ticket = ticketMention(full)

  expect(ticket?.number).toBe('r72')
  expect(select('Quem fecha ' + full + '?', ...refs)).toEqual([full])
  expect(select('DOC-R72', ...refs)).toEqual([])
  expect(select('DOC-72', 'DOC-72/2026', 'DOC-72.1', 'DOC-72')).toEqual(['DOC-72'])
  expect(ticketCodes(full)).toBeNull()
  expect(ticketMention('DOC-R72/2026 e DOC-R73/2026')).toBeUndefined()
})

test('match a requested attribute near an alias, without borrowing a value from another sentence', () => {
  const accepts = relevantToQuestion('Em qual horário posso marcar uma call?')

  expect(accepts('Agende as reuniões às 14h. A sala é pequena.')).toBe(true)
  expect(accepts('Reuniões no salão. O restaurante abre às 14h.')).toBe(false)
})

test('a trip and a seat can share the workplace without answering the same question', () => {
  const seat = 'Minha mesa de trabalho fica junto à janela.'
  const trip = 'Pego o metrô para chegar ao escritório.'

  for (const [query, answer, other] of [
    ['Onde sentar na empresa?', seat, trip],
    ['Como eu chego ao trabalho?', trip, seat],
  ] as const) {
    expect(select(query, other, answer)).toEqual([answer])
    expect(relevantToQuestion(query)(answer)).toBe(true)
    expect(relevantToQuestion(query)(other)).toBe(false)
  }
  expect(relevantToQuestion('Onde sentar no auditório?')(seat)).toBe(false)
  expect(relevantToQuestion('Como vou enviar o convite?')('O convite segue pelos Correios.')).toBe(
    true,
  )
})

test('a multi-word topic ranks the right attribute of a named project', () => {
  for (const [query, answer] of [
    ['Qual o teto de gastos do projeto Ipê?', 'O limite de despesas do projeto Ipê é baixo.'],
    ['Até quando se inscrever no projeto Ipê?', 'A inscrição no projeto Ipê termina amanhã.'],
    [
      'Onde encontro os arquivos originais do projeto Ipê?',
      'Os dados brutos do projeto Ipê ficam no servidor.',
    ],
  ] as const)
    expect(
      select(query, 'O projeto Ipê tem sede no porto.', answer, answer.replace('Ipê', 'Cedro'))[0],
    ).toBe(answer)
})

test('a narrow negative lookup requires the subject and exclusion in the same statement', () => {
  for (const [query, answer, opposite, other] of [
    [
      'Quando não queremos entrega?',
      'Evitamos entregas aos domingos.',
      'Queremos entrega aos domingos.',
      'Evitamos compras aos domingos.',
    ],
    [
      'Quando a piscina não abre no domingo?',
      'A piscina abre aos domingos, exceto em feriados.',
      'A piscina abre aos domingos.',
      'A academia abre aos domingos, exceto em feriados.',
    ],
    [
      'Posso comentar sem identificação no Portal novo?',
      'O Portal novo aceita comentários anônimos.',
      'O Portal novo aceita comentários identificados.',
      'O Portal antigo aceita comentários anônimos.',
    ],
  ] as const) {
    expect(notebookQuestion(query)).toBeDefined()
    expect(select(query, opposite, other, answer)).toEqual([answer])
    expect(select(query, opposite)).toEqual([])
    expect(select(query, opposite + ' ' + other)).toEqual([])
    expect(relevantToQuestion(query)(answer)).toBe(true)
    expect(relevantToQuestion(query)(opposite)).toBe(false)
  }
})

test('a time boundary needs a clock and a matching subject', () => {
  for (const [question, answer] of [
    ['Até que horas a biblioteca funciona?', 'A biblioteca fecha às 18h.'],
    ['A partir de que horas a biblioteca funciona?', 'A biblioteca abre às 9h.'],
  ] as const) {
    const accepts = relevantToQuestion(question)

    expect(directQuestion(question)).toBe(true)
    expect(accepts(answer)).toBe(true)
    expect(accepts('A biblioteca funciona aos sábados.')).toBe(false)
    expect(accepts('A oficina abre às 10 horas.')).toBe(false)
  }
})

test('a trip keeps both the mode and destination ahead of unrelated common words', () => {
  const distractions = [
    'Minha bicicleta é azul.',
    'Vou à padaria toda manhã.',
    'Vou redigir o contrato no escritório.',
    'Pego café na empresa.',
    'Pedalo ao mercado. Tenho uma mesa na empresa.',
  ]

  for (const [query, answer, other, verb] of [
    [
      'Como eu chego de bike à empresa?',
      'Pedalo até o escritório.',
      'Dirijo até a firma.',
      'pedalo',
    ],
    ['Como vou de carro ao emprego?', 'Dirijo até a firma.', 'Pedalo até a firma.', 'dirijo'],
    [
      'Como chego a pé até o trabalho?',
      'Caminho até a empresa.',
      'Vou de trem à firma.',
      'caminho',
    ],
  ] as const) {
    const { groups } = personalQuestion(query)
    const candidates = [...distractions, other, answer]
    const accepts = relevantToQuestion(query)

    expect(implicitTerms(query, groups).split(' ').slice(0, 12)).toContain(verb)
    expect(select(query, ...candidates)).toEqual([answer])
    expect(candidates.filter(accepts)).toEqual([answer])
  }
  const unrelated = 'Qual a cor da bicicleta?'

  expect(implicitTerms(unrelated, personalQuestion(unrelated).groups)).not.toContain('pedalo')
  expect(relevantToQuestion('Como vou ao trabalho?')('Pego café na empresa.')).toBe(false)
})

test('an overdue item beats another topic for the same account regardless of row order', () => {
  const other = 'Na conta Lago Branco, Dora negocia a renovação.'
  const target = 'Na conta Lago Branco, Lia acompanha os pagamentos em atraso.'
  const query = 'Quem acompanha os atrasados da Lago Branco?'

  for (const rows of [
    [other, target],
    [target, other],
  ])
    expect(select(query, ...rows)[0]).toBe(target)
  expect(select('Quem negocia a renovação da Lago Branco?', target, other)[0]).toBe(other)
})

test('an overdue qualifier matches both adjective forms and the prepositional phrase', () => {
  const other = 'Na conta Ipê há um pedido de devolução de materiais.'
  const answer = 'Na conta Ipê, Rui trata de faturas atrasadas.'

  expect(select('Quem cobra valores em atraso da Ipê?', other, answer)[0]).toBe(answer)
  expect(select('Quem cobra os atrasados da Ipê?', other, answer)[0]).toBe(answer)
})

test('a matching affirmative action breaks a tie without hiding negative evidence', () => {
  const yes = 'Eu guardo as chaves no escritório.'
  const no = 'Eu nunca guardo senhas no escritório.'
  const question = 'O que eu guardo no escritório?'

  expect(select(question, no, yes)).toEqual([yes, no])
  expect(select(question, yes, no)).toEqual([yes, no])
  expect(select(question, no)).toEqual([no])
  const other = 'Eu guardo o material no escritório.'

  expect(select(question, other, yes)).toEqual([other, yes])
  const omit = 'Nós não enviamos anexos no boletim.'
  const send = 'Nós enviamos notícias no boletim.'

  expect(select('O que nós enviamos no boletim?', omit, send)).toEqual([send, omit])
  expect(select('O que eu nunca guardo no escritório?', no, yes)).toEqual([no, yes])
  expect(select('O que eu nunca guardo no escritório?', yes, no)).toEqual([no, yes])
  expect(select('O que eu guardo na cozinha?', no, yes)).toEqual([no, yes])
})

test('a denial elsewhere leaves affirmative answers in their given order', () => {
  const yes = 'The library is open on Thursdays.'
  const no = 'The library is not open on Sundays.'
  const other = 'The library is open on Mondays and does not charge admission.'
  const q = 'When is the library open?'

  expect(select(q, no, yes)).toEqual([yes, no])
  expect(select(q, yes, no)).toEqual([yes, no])
  expect(select(q, other, yes)).toEqual([other, yes])
  expect(select('When is the library not open?', no, yes)).toEqual([no, yes])
  expect(select('When is the library not open?', yes, no)).toEqual([no, yes])
  expect(select('When is the library not open?', other, yes)).toEqual([other, yes])
  expect(select('When is the library not open?', yes)).toEqual([yes])
  const unrelated = 'The theater is not open on Fridays.'

  expect(select('When is the library not open?', yes, unrelated)).toEqual([yes, unrelated])
  expect(select(q, no)).toEqual([no])
})

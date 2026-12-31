import { describe, expect, test } from 'bun:test'

import { comparisonPlan, singleTeamTopic, teamComparison } from './team-comparison'

const read = (text: string) => text
const query = 'Quem revisa contratos na Seda e na Praia Azul?'
const a = 'Na Seda, a diretoria revisa contratos.'
const b = 'Na Praia Azul, o conselho revisa contratos.'
const exception = 'Na Seda, para contratos de câmbio, a auditoria revisa contratos.'
const wrong = 'Na Praia Azul, a equipe de marketing revisa orçamentos.'

describe('comparison of team memory records', () => {
  test('reserves space for the other company, retaining exceptions and shared clauses', () => {
    const shared = 'Na Seda e na Praia Azul, o jurídico revisa contratos em litígio.'

    expect(teamComparison(query, [a, exception, b, shared], read)).toEqual([
      a,
      b,
      exception,
      shared,
    ])
    expect(comparisonPlan(query, [shared], read)?.lookup).toBeUndefined()
  })
  test('requires a whole name in order and evidence about the same topic', () => {
    const shuffled = 'Na Azul, a Praia revisa contratos.'
    const neighbor = 'Na Praia Azulada, o assessor revisa contratos.'
    const plan = comparisonPlan(query, [a, wrong, shuffled, neighbor], read)

    expect(plan?.rows).toEqual([a])
    expect(plan?.lookup?.name).toBe('Praia Azul')
    expect(comparisonPlan(query, [b], read)?.lookup?.name).toBe('Seda')
    expect(comparisonPlan(query, [wrong], read)?.lookup).toBeUndefined()
  })
  test('does not confuse a shorter company with a branch or a connector with the topic', () => {
    const firm = 'Na Praia, a gerência revisa contratos.'
    const branch = 'Na Praia Norte, o conselho revisa contratos.'

    for (const q of [
      'Quem revisa contratos nas empresas Praia e Seda?',
      'Quem revisa contratos na empresa Praia e na empresa Seda?',
      'Quem revisa contratos entre Praia e Seda?',
    ]) {
      expect(teamComparison(q, [a, branch, firm], read)).toEqual([firm, a])
      expect(comparisonPlan(q, [a, branch], read)?.lookup?.name).toBe('Praia')
    }
  })
  test('does not guess a second identity or change the meaning of a literal search', () => {
    for (const q of [
      'Quem revisa contratos na Seda e na Séda?',
      'Quem revisa contratos na Seda e na Seda Nova?',
      'Quem revisa contratos na Seda e na Praia Azul e na Pedra?',
      'Quem não revisa contratos na Seda e na Praia Azul?',
      'Quem revisa contratos TN-457 na Seda e na Praia Azul?',
      'Quem revisa contratos na Seda?',
      'Seda Praia Azul',
      'Seda vs Praia Azul',
    ])
      expect(comparisonPlan(q, [a], read)?.lookup).toBeUndefined()
  })
})

describe('short team queries for a single named subject', () => {
  test('retains the transaction and name in either order', () => {
    for (const query of [
      'Seda revisa contratos responsável',
      'contratos Seda revisão',
      'Seda contrato',
      'Quem revisa contratos na Seda?',
    ]) {
      const topic = singleTeamTopic(query)

      expect(topic?.name).toBe('Seda')
      expect(topic?.accepts('Na Seda, o conselho revisa contratos.')).toBe(true)
      expect(topic?.accepts('Na Seda, o conselho revisa cadastros.')).toBe(false)
      expect(topic?.accepts('Na Seda Nova, o conselho revisa contratos.')).toBe(false)
    }
  })
  test('requires a complete compound name and honors accents', () => {
    const match = singleTeamTopic('reservas Praia Azul revisor responsável')

    expect(match?.accepts('Na Praia Azul, a direção revisa reservas.')).toBe(true)
    expect(match?.accepts('Na Praia Sul, a direção revisa reservas.')).toBe(false)
    expect(
      singleTeamTopic('Âncora pagamentos')?.accepts('Na Ancora, o conselho revisa pagamentos.'),
    ).toBe(true)
  })
  test('leaves ambiguous subjects, literal syntax and negative filters alone', () => {
    for (const query of [
      'Quem não revisa compras na Seda?',
      'Seda compras RB-123',
      'Seda pagamento 1500',
      'compras aprovação',
      'compras seda',
      'Compras aprovação',
      'revisa contratos',
      'Seda aprova contratos e compras',
      'Seda e Praia Azul revisam contratos',
      'Praia Azul Praia Norte contratos',
      'Seda',
      'Seda contratos auditoria',
      'Seda contratos "urgente"',
      'Seda contratos -auditoria',
    ])
      expect(singleTeamTopic(query)).toBeUndefined()
  })
})

describe('balanced evidence under a shared cutoff', () => {
  test('retains the second rule of the less frequent company, even without the verb', () => {
    const repeated = Array.from({ length: 7 }, (_, i) => `${a} Unidade ${i}`)
    const rare = 'Na Praia Azul, contratos urgentes vão ao conselho.'

    expect(teamComparison(query, [...repeated, b, rare], read)?.slice(0, 4)).toEqual([
      `${a} Unidade 0`,
      b,
      `${a} Unidade 1`,
      rare,
    ])
  })
  test('accepts a second article, some business prefixes and a legal suffix', () => {
    const q = 'Qual a diferença entre o fluxo de revisão de pagamentos da Maré e o da Serra Azul?'
    const one = 'Para Maré, o conselho revisa pagamentos.'
    const two = 'Serra Azul Ltda revisa pagamentos.'

    expect(teamComparison(q, [one, two], read)).toEqual([one, two])
    const editor = 'Editora Seda revisa contratos.'

    expect(teamComparison(query + ' Responda por empresa.', [editor, b], read)).toEqual([editor, b])
  })
  test('recognizes connected names and acronyms but preserves numeric and ambiguous searches', () => {
    const q = 'Quem revisa contratos na XP e no Banco do Vale?'
    const rows = [
      'Na XP, o diretor revisa contratos.',
      'No Banco do Vale, a gerente revisa contratos.',
    ]

    expect(teamComparison(q, rows, read)).toEqual(rows)
    expect(teamComparison('revisão de contratos XP e Banco do Vale', rows, read)).toEqual(rows)
    expect(
      teamComparison('Quem revisa contratos para XP e Ouro por 1000 reais?', rows, read),
    ).toBeUndefined()
    expect(teamComparison(query + ' Não inclua exceções.', [a, b], read)).toBeUndefined()
  })
})

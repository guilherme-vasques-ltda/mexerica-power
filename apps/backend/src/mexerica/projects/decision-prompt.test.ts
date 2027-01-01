import { expect, test } from 'bun:test'

import { decisionGuidance, playbookExcerpt } from './decision-prompt'

const policy = (...clauses: string[]) => ({ id: 'policy', revision: 2, clauses })

test('a date, a price, a preposition or a negation alone does not introduce another policy', () => {
  expect(
    decisionGuidance(
      ['Não ultrapassar R$ 300 para a campanha de 2027'],
      [
        policy('Não usar o elevador para obras'),
        policy('Salas de 300 lugares em 2027'),
        policy('Entrega de uniformes'),
        policy(),
      ],
    ),
  ).toEqual([])
})

test('a conflicting rule keeps its exceptions, including clauses not repeating the title', () => {
  const relevant = policy('Toda campanha usa público Brasil', 'Exceto no piloto.')

  expect(
    decisionGuidance(['Campanha\nPúblico: Sul'], [policy('Horário do almoço'), relevant]),
  ).toEqual([{ rule: relevant, score: 2, clauses: relevant.clauses }])
})

test('retains short subjects, ranks matching clauses and respects the existing caps', () => {
  const rule = policy(
    'Política',
    'Ler manual',
    'Pedir acesso',
    'Checar custo',
    'Revisar',
    'IA sem autorização é proibida',
  )
  const found = decisionGuidance(
    ['IA'],
    Array.from({ length: 6 }, (_, i) => ({ ...rule, id: String(i) })),
  )

  expect(found).toHaveLength(4)
  expect(found[0]?.clauses).toHaveLength(5)
  expect(found[0]?.clauses[0]).toBe('IA sem autorização é proibida')
})

test('a clipped Playbook cannot stand in for a publication or rule out an exception', () => {
  const rule = policy(`<action>${'x'.repeat(200)}except for trials`)
  const [hit] = decisionGuidance(['action'], [rule])
  const line = playbookExcerpt(hit!)

  expect(line).toContain('Team Playbook policy r2')
  expect(line).toContain('partial lead')
  expect(line).toContain('…')
  expect(line).not.toContain('<action>')
  expect(line).not.toContain('Published company')
})

import { expect, test } from 'bun:test'

import { preferSpecificFormat } from './memory-attributes'
import { crowdedSearch } from './memory-crowded-search'
import { focusedResults, personalQuestion, questionGroups } from './memory-question'
import { groupScore } from './memory-question-terms'
import { notebookQuestion } from './notebooks/question'
import { terms } from './notebooks/terms'

const page = ['Azul', 'Verde', 'Branco'].map((name) => ({
  title: 'Manual ' + name,
  text: 'Veja a edição anterior.',
}))

const retry = (query: string, rows = page) =>
  crowdedSearch(query, personalQuestion(query).groups, rows, page.length)

test('recover multiple details even when the whole first page matched one title word', () => {
  const query = 'manual montagem título limite caracteres'
  const lookup = retry(query)
  const answer = {
    title: 'Redação',
    text: 'Em manuais de montagem, use títulos de até 80 caracteres.',
  }

  expect(lookup?.keywords).not.toContain('manual')
  expect(lookup?.keywords).toContain('titulos')
  expect(
    lookup?.answers([
      ...page,
      { title: 'Outro', text: 'Montagem título limite caracteres' },
      answer,
    ]),
  ).toEqual([answer])
})

test('a lookup covering only a repeated title cannot remove the name, scope or syntax', () => {
  const query = 'manual montagem título'
  const named = retry('manual montagem título Brisa')

  expect(named?.answers([{ title: 'Manual', text: 'Montagem título da Serra.' }])).toEqual([])
  expect(retry(query, page.slice(1))).toBeUndefined()
  expect(
    retry(
      query,
      page.map((row) => ({ ...row, text: 'Montagem.' })),
    ),
  ).toBeUndefined()
  for (const other of [
    'manual',
    'manual montagem',
    'manual AB-17 título',
    'manual sem título novo',
    '"manual" montagem título',
  ])
    expect(retry(other)).toBeUndefined()
})

test('a keyword description of a first job cannot be crowded out by market surveys', () => {
  const rows = page.map((row) => ({ ...row, title: 'Mercado regional' }))
  const query = 'cargo mercado de trabalho primeiro emprego'
  const answer = { title: 'Carreira', text: 'Meu primeiro emprego foi na biblioteca.' }

  expect(retry(query, rows)?.answers([answer, ...rows])).toEqual([answer])
})

test('a question about collecting arrears needs the debt and the full account in a notebook', () => {
  const query = 'Quem cobra os atrasados da Lagoa Grande?'
  const answer = 'Na Lagoa Grande, Ana acompanha as faturas em atraso.'
  const other = 'Na Lagoa Grande, Beto negocia a renovação.'
  const late = 'Na Lagoa Grande, a entrega está em atraso.'
  const groups = questionGroups(query)

  expect(notebookQuestion(query)).toBeDefined()
  expect(groupScore(groups, new Set(terms(answer)))).toBe(groups.length)
  expect(
    focusedResults(query, [other, late, answer.replace('Grande', 'Sul'), answer], (s) => s),
  ).toEqual([answer])
  expect(questionGroups('Quem cobra o serviço?')[0]).toEqual([['cobra']])
})

test('a file extension is not a second topic that proves a format for a subtype', () => {
  const specific = 'As fichas de matrícula terminam com os contatos.'
  const generic = 'Minhas fichas são enviadas em PDF.'

  for (const query of ['formato de arquivo fichas de matrícula', 'fichas de matrícula PDF'])
    expect(preferSpecificFormat(query, [generic, specific], (s) => s)).toEqual([specific])
})

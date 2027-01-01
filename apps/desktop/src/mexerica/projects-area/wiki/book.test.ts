import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  ancestorsOf,
  blocksOfPage,
  chapterIndex,
  chapterOf,
  childrenOf,
  plainText,
  readingOrder,
  relationsOf,
  searchBook,
  textKey,
} from './book.ts'

import type { WikiBlock, WikiPage } from '../../../../shared/mexerica/project-wiki.ts'

function page(id: string, parent?: string, over: Partial<WikiPage> = {}): WikiPage {
  return {
    id,
    ...(parent ? { parent } : {}),
    title: id,
    about: `Sobre ${id}.`,
    depends: [],
    related: [],
    sources: [{ kind: 'project' }],
    changedAt: '2026-12-20T12:00:00.000Z',
    ...over,
  }
}

function block(id: string, pageId: string, text: string, over: Partial<WikiBlock> = {}): WikiBlock {
  return { id, page: pageId, text, by: 'ai', sources: [{ kind: 'project' }], ...over }
}

const pages = [
  page('cap1', undefined, { title: 'Começando', depends: ['cap2'], related: ['cap3'] }),
  page('a', 'cap1', { title: 'O que é' }),
  page('a1', 'a', { title: 'Palavras' }),
  page('cap2', undefined, { title: 'Pessoas', related: ['a'] }),
  page('cap3', undefined, { title: 'Código', depends: ['cap1'] }),
  page('b', 'cap3', { title: 'Regras' }),
  page('orfa', 'sumiu', { title: 'Sem pai' }),
]

test('the tree keeps reading order and every page is reachable', () => {
  assert.deepEqual(
    childrenOf(pages, null).map((item) => item.id),
    ['cap1', 'cap2', 'cap3', 'orfa'],
  )
  assert.deepEqual(
    readingOrder(pages).map(({ page: item, level }) => [item.id, level]),
    [
      ['cap1', 0],
      ['a', 1],
      ['a1', 2],
      ['cap2', 0],
      ['cap3', 0],
      ['b', 1],
      ['orfa', 0],
    ],
  )
  assert.deepEqual(
    readingOrder([page('x', 'y'), page('y', 'x')]).map(({ page: item }) => item.id),
    ['x', 'y'],
    'a cycle never drops a page or loops forever',
  )
})

test('ancestors and chapter come from the parent chain', () => {
  assert.deepEqual(
    ancestorsOf(pages, 'a1').map((item) => item.id),
    ['cap1', 'a'],
  )
  assert.deepEqual(ancestorsOf(pages, 'cap1'), [])
  assert.equal(chapterOf(pages, 'a1')?.id, 'cap1')
  assert.equal(chapterOf(pages, 'b')?.id, 'cap3')
  assert.equal(chapterIndex(pages, 'a1'), 0)
  assert.equal(chapterIndex(pages, 'b'), 2)
  assert.equal(chapterOf(pages, 'nada'), undefined)
  assert.equal(ancestorsOf(pages, 'nada').length, 0)
  assert.equal(chapterIndex(pages, 'nada'), -1)
})

test('relations drop the page, its parent and children, and never repeat a page', () => {
  const rich = [
    page('cap', undefined, { title: 'Capítulo', related: ['pai'] }),
    page('pai', undefined, { title: 'Pai', depends: ['needPage', 'filho'], related: ['cap', 'z'] }),
    page('filho', 'pai', { title: 'Filho', depends: ['pai'] }),
    page('filha', 'pai', { title: 'Filha', depends: ['pai'] }),
    page('needPage', undefined, { title: 'Antes' }),
    page('x', undefined, { title: 'Usa', depends: ['pai'] }),
    page('z', undefined, { title: 'Também', related: ['pai'] }),
    page('cap2', undefined, { title: 'Outro capítulo' }),
  ]

  const rel = relationsOf(rich, rich[1])

  assert.deepEqual(
    rel.need.map((item) => item.id),
    ['needPage'],
    'a child that the page depends on is not a need',
  )
  assert.deepEqual(
    rel.used.map((item) => item.id),
    ['x'],
    'children that depend on it do not count as users',
  )
  assert.deepEqual(
    rel.also.map((item) => item.id),
    ['cap', 'z'],
    'both sides of a related link give one entry, never the parent or a child',
  )
  assert.equal(new Set(rel.also.map((item) => item.id)).size, rel.also.length)

  const withUsed = [
    page('p', undefined, { depends: ['q'] }),
    page('q', undefined),
    page('r', undefined, { depends: ['p', 'q'], related: ['q'] }),
  ]
  const rel2 = relationsOf(withUsed, withUsed[0])

  assert.deepEqual(
    rel2.need.map((item) => item.id),
    ['q'],
  )
  assert.deepEqual(
    rel2.used.map((item) => item.id),
    ['r'],
  )
  assert.deepEqual(rel2.also, [], 'need and used are never repeated in also')
})

test('search ignores accents in title and text and shows the excerpt around the match', () => {
  const blocks = [
    block('b1', 'a', 'A **Conversa** guarda tudo. [Veja](wiki:cap1) também.', {
      heading: 'Como funciona',
    }),
    block(
      'b2',
      'cap3',
      '```mermaid\nflowchart LR\n```\n\n| Etapa | Quem |\n|---|---|\n| Código | Ana |',
    ),
  ]
  const hits = searchBook(pages, blocks, 'conversa')

  assert.equal(hits[0].page.id, 'a')
  assert.equal(hits[0].titleMatch, false)
  assert.equal(hits[0].excerpt?.match, 'Conversa')
  assert.match(hits[0].excerpt?.before ?? '', /Como funciona\. A $/)
  assert.match(hits[0].excerpt?.after ?? '', /^ guarda/)

  const byTitle = searchBook(pages, blocks, 'codigo')

  assert.equal(byTitle[0].page.id, 'cap3')
  assert.equal(byTitle[0].titleMatch, true)
  assert.equal(byTitle[0].summary, 'Sobre cap3.')
  assert.equal(byTitle[0].excerpt, undefined)

  const byBody = searchBook(pages, blocks, 'TABELA')

  assert.deepEqual(byBody, [], 'table separator is not searchable text')
  assert.equal(searchBook(pages, blocks, 'etapa')[0].page.id, 'cap3')
  assert.equal(searchBook(pages, blocks, '  ').length, 0)
  assert.equal(searchBook(pages, blocks, 'a', 1).length, 1)
  assert.equal(textKey('Código É AÇÃO'), 'codigo e acao')
})

test('plain text turns markdown into what the reader sees and keeps only the page parts', () => {
  assert.equal(
    plainText('# Título\n\n- [Link](wiki:x) e `código`\n\n| A | B |\n|---|---|\n| 1 | 2 |'),
    'Título Link e código A B 1 2',
  )
  assert.equal(plainText('**Negrito** e _itálico_'), 'Negrito e itálico')
  assert.equal(plainText('```js\nconst x = 1\n```'), 'const x = 1')
  const blocks = [block('1', 'a', 'um'), block('2', 'cap1', 'dois'), block('3', 'a', 'três')]

  assert.deepEqual(
    blocksOfPage(blocks, 'a').map((item) => item.id),
    ['1', '3'],
  )
})

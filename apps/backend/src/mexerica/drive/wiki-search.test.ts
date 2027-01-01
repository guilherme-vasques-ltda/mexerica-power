// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'

import { allowLive, nearPages, wikiMatcher } from './wiki-search'

test('live reads of published text are limited per person or bot per minute', () => {
  const at = 1_000_000

  for (let i = 0; i < 10; i++) expect(allowLive('team:a', at + i)).toBe(true)
  expect(allowLive('team:a', at + 10)).toBe(false)
  // Someone else is not held back, and a minute later the first one may read again.
  expect(allowLive('team:b', at + 10)).toBe(true)
  expect(allowLive('team:a', at + 60_001)).toBe(true)
})

test('Wiki queries keep their words and complete identifiers together across revisions', () => {
  const match = wikiMatcher('revisões EXP-N34/2026')

  expect(match('Revisão (exp-n34/2026).')).toBe(true)
  for (const text of [
    'EXP-N34/2026 sem destinatário',
    'Revisão de 2026. EXP-N34/2025',
    'EXP-N34/20260. Revisão de 2026.',
    'Revisão de 2026 EXP-N34',
    'EXP-N34/2026-A revisão',
    'Revisão EXP-N34/2026.7',
    'Revisão EXP N34 2026',
    'Revisão EXP-N34/2026/alfa',
    'Revisão EXP-N34-2026',
  ])
    expect(match(text)).toBe(false)
})

test('two codes need two literal hits, not a permutation of the right tokens', () => {
  const match = wikiMatcher('AB-143/2026 PJ-208/2025')

  expect(match('PJ-208/2025 substitui AB-143/2026.')).toBe(true)
  expect(match('PJ-208/2026 substitui AB-143/2025.')).toBe(false)
  expect(match('PJ-208/2025 substitui AB-143/2025 em 2026.')).toBe(false)
})

test('a missing or related code gives no accidental partial match', () => {
  for (let n = 1; n <= 30; n++) {
    const id = `REF-X${n}/2027`
    const match = wikiMatcher(id)

    expect(match(id)).toBe(true)
    expect(match(`${id}-B`)).toBe(false)
    expect(match(`REF-X${n}/2026 em 2027`)).toBe(false)
  }
  expect(wikiMatcher('...')('any text')).toBe(false)
  expect(wikiMatcher('propostas revisao')('Revisão das propostas')).toBe(true)
  expect(wikiMatcher('revisão propostas sem taxa')('Revisão de propostas')).toBe(false)
})

test('a word finds its plural and the plural finds the word', () => {
  for (const [query, text] of [
    ['troca', 'Política de trocas'],
    ['trocas', 'Troca de tamanho'],
    ['prazo troca cliente', 'Prazos de trocas dos clientes'],
  ] as const)
    expect(wikiMatcher(query)(text)).toBe(true)
  expect(wikiMatcher('troca')('Trocar de turno')).toBe(false)
  expect(wikiMatcher('LOJAS-12')('LOJA-12')).toBe(false)
  expect(wikiMatcher('mas')('ma')).toBe(false)
})

test('a question no page has in full offers the closest pages, never for a code', () => {
  const page = (title: string, text = '') => ({ id: title, title, version: 1, text })
  const pages = [
    page('Empréstimo de equipamentos', 'Devolver no prazo de dois dias.'),
    page('Política de trocas', 'Trocas em até 12 dias, com o comprovante.'),
    page('Cardápio'),
  ]
  const titles = (query: string) => nearPages(query, pages)?.map(({ title }) => title)

  expect(titles('prazo política de trocas')).toEqual([
    'Política de trocas',
    'Empréstimo de equipamentos',
  ])
  expect(titles('férias coletivas')).toBeUndefined()
  expect(titles('trocas')).toBeUndefined()
  expect(titles('política trocas EXP-N34/2026')).toBeUndefined()
  expect(JSON.stringify(nearPages('prazo de trocas', pages))).not.toContain('comprovante')
})

test('a surge of identities must not reset an existing live text budget', () => {
  for (let i = 0; i < 10; i++) expect(allowLive('busy:actor', 10_000 + i)).toBe(true)
  for (let i = 0; i < 10_005; i++) allowLive(`busy:${i}`, 11_000)
  expect(allowLive('busy:actor', 11_001)).toBe(false)
  expect(allowLive('busy:actor', 90_000)).toBe(true)
})

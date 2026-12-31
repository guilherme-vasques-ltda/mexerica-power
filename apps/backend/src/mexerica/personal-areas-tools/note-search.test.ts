import { expect, test } from 'bun:test'

import { noteExcerpt, notePatterns } from './note-search'
import { NOTES_RUN } from './run-notes'

import type { Services } from './run-shared'

const matches = (query: string, ...fields: string[]) =>
  notePatterns(query).every((re) => fields.some((value) => re.test(value)))

test('matches Portuguese names and accents, requiring the qualifier and the requested detail', () => {
  const query = 'Qual é o prazo da Aurora Norte?'

  expect(matches(query, 'Aurora Norte', 'Prazo até quarta')).toBe(true)
  expect(matches(query, 'Aurora Sul', 'Prazo do vento norte')).toBe(false)
  expect(matches(query, 'Orçamento Aurora Norte')).toBe(false)
  expect(matches('reuniao', 'Reunião')).toBe(true)
  expect(matches('REUNIÃO', 'reuniao'.normalize('NFD'))).toBe(true)
  expect(matches('reuniao', 'Reunião'.normalize('NFD'))).toBe(true)
  expect(matches('Ana', 'Mariana')).toBe(false)
  expect(matches('Prazo equipe A', 'Prazo equipe B')).toBe(false)
  expect(matches('TR-428', 'TR-4289')).toBe(false)
  expect(matches('Quem aprova o café?', 'Bia aprova o cafe.')).toBe(true)
})

test('preserves quoted phrases, negations and literal symbols', () => {
  expect(matches('"Ana de Paula"', 'Ana de Paula')).toBe(true)
  expect(matches('“Ana de Paula”', 'Ana Paula')).toBe(false)
  expect(matches('não aprovar', 'Vamos aprovar')).toBe(false)
  expect(matches('sem açúcar', 'Com açúcar')).toBe(false)
  expect(matches('x.*y', 'xxy')).toBe(false)
  expect(matches('x.*y', 'teste x.*y')).toBe(true)
})

test('a late hit stays visible despite a repeated title and Unicode before the match', () => {
  const body = `Aurora Norte ${'🟠'.repeat(260)} prazo na sexta ${'a'.repeat(400)}`
  const hit = noteExcerpt(body, notePatterns('prazo Aurora Norte'), 'Aurora Norte')

  expect(hit.preview).toContain('prazo na sexta')
  expect(hit.preview.isWellFormed()).toBe(true)
  expect(Array.from(hit.preview)).toHaveLength(240)
  expect(hit.clipped).toBe(true)
})

test('private chat returns excerpts, no full body, and withholds a secret even outside the excerpt', async () => {
  const row = { id: 'id', category: '', title: 'Nota', updatedAt: '2026-12-30' }
  const search = () =>
    Promise.resolve([
      { ...row, body: `${'a'.repeat(800)} prazo na sexta` },
      { ...row, id: 'hidden', body: `senha: ficticia\n${'b'.repeat(800)} prazo quarta` },
    ])
  const result = await NOTES_RUN.personal_notes_find(
    { userId: 'u', teamId: 't', server: 's' },
    { query: 'prazo' },
    { notes: { search } } as unknown as Services,
  )

  expect(result).toMatchObject({
    notes: [{ preview: expect.stringContaining('sexta'), clipped: true }],
    more: false,
    incomplete: true,
  })
  expect(JSON.stringify(result)).not.toMatch(/hidden|quarta|body|ficticia|a{300}/u)
})

test('separates a distant topic and answer without expanding the budget', () => {
  const body = `Aurora Norte. ${'X'.repeat(800)} O prazo termina na sexta.`
  const hit = noteExcerpt(body, notePatterns('Qual o prazo da Aurora Norte?'))

  expect(hit.preview).toContain('Aurora Norte')
  expect(hit.preview).toContain(' … ')
  expect(hit.preview).toContain('prazo termina na sexta')
  expect(Array.from(hit.preview)).toHaveLength(240)
})

test('a question can use a duration and invert the subject without losing it', () => {
  expect(matches('Qual é o prazo do projeto Lua?', 'Projeto Lua vence em 12 dias')).toBe(true)
  expect(matches('Qual é o prazo do projeto Lua?', 'Projeto Sol vence em 12 dias')).toBe(false)
  expect(matches('Qual é o prazo do projeto Lua?', 'Projeto Lua custa 12 reais')).toBe(false)
  expect(matches('prazo', '12 dias')).toBe(false)
  expect(
    matches('Onde deve ficar o arquivo Verde?', 'Arquivo Verde deve ficar na pasta do time'),
  ).toBe(true)
  expect(
    matches('Onde deve ficar o arquivo Verde?', 'Arquivo Azul deve ficar na pasta verde'),
  ).toBe(false)
})

test('a match only in the title keeps the opening and the closing action in one budget', () => {
  const body = `Meeting with Bea. ${'🟠'.repeat(340)} Next step: call the supplier.`
  const hit = noteExcerpt(body, notePatterns('PR-D7/24'), 'Log PR-D7/24')

  expect(hit.preview).toContain('Meeting with Bea.')
  expect(hit.preview).toContain(' … ')
  expect(hit.preview).toEndWith('call the supplier.')
  expect(hit.preview.isWellFormed()).toBe(true)
  expect(Array.from(hit.preview)).toHaveLength(240)
  expect(hit.clipped).toBe(true)
  expect(noteExcerpt(body, [], 'Log PR-D7/24').preview).not.toContain('supplier')
})

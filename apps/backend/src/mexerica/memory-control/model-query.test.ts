import { expect, mock, setSystemTime, test } from 'bun:test'

import { gatewayPayload } from '../ai-gateway-budget'

import { memoryModelCatalog, selectMemoryModel } from './model-config'
import { canNarrow, memoryQueryFallback, narrowedPhrase } from './model-query'

const muse = { id: 'ember', route: 'openrouter/meta/muse-ember-1.1' }
const catalog = memoryModelCatalog([
  { id: 'dynamic-unidentified', route: 'dynamic/example' },
  { id: 'other', route: 'anthropic/claude-test' },
  muse,
])
const owner = { userId: 'pessoa', teamId: 'grupo' }
const prefs = {
  revision: 0,
  paused: false,
  ignoredSources: [],
  temporaryTasks: [],
  reviewEnabled: false,
  memoryModel: { routeId: muse.id, effort: 'low' as const },
}

test('stay local until the person chooses a configured route', () => {
  expect(catalog.map((row) => row.id)).toEqual(['other', muse.id])
  expect(selectMemoryModel(undefined, catalog)).toBeUndefined()
  expect(selectMemoryModel({ routeId: muse.id, effort: 'low' }, catalog)).toMatchObject({
    id: muse.id,
    effort: 'low',
  })
  expect(selectMemoryModel(null, catalog)).toBeUndefined()
  expect(selectMemoryModel(undefined, [])).toBeUndefined()
  expect(selectMemoryModel({ routeId: 'other', effort: 'high' }, catalog)).toBeUndefined()
  expect(selectMemoryModel({ routeId: 'other', effort: 'default' }, catalog)?.id).toBe('other')
})

test('keep code, negation, destination and names out of the reformulation path', () => {
  for (const query of [
    'onde está o registro PROJ-A12/2026?',
    'o que nunca uso no relatório?',
    'somente notas da visita passada',
    'onde salvei minha chave pessoal',
    'resultado do exame de HIV da Maria Souza',
    'tratamento de depressão do meu filho',
    'em quem votei para prefeito ano passado',
    'minha religião e orientação sexual atual',
    'dados do cartão de crédito do banco',
    'casa rio pedra lua sol mar vento folha areia nuvem ponte trigo',
  ])
    expect(canNarrow(query)).toBe(false)
  expect(
    narrowedPhrase('onde prefiro anotar projetos da Aurora', 'anotar projetos'),
  ).toBeUndefined()
  expect(narrowedPhrase('onde prefiro anotar projetos da Aurora', 'projetos da Aurora')).toBe(
    'projetos da Aurora',
  )
  expect(
    narrowedPhrase('onde prefiro anotar projetos da Aurora', 'projetos da empresa'),
  ).toBeUndefined()
})

test('the guarded fallback sends only the search phrase once and uses gateway reasoning', async () => {
  const complete = mock(async () => 'anotar projetos da Aurora')
  let mayLeave = false
  const deps = {
    catalog: async () => catalog,
    saved: async () => prefs,
    mayLeave: async () => mayLeave,
    complete,
  }
  const question = 'onde prefiro anotar projetos da Aurora'
  const query = (id: string, allow = true) =>
    memoryQueryFallback(owner, 'private', id, question, async () => allow, deps)

  expect(await query('kept here')).toBeUndefined()
  mayLeave = true
  expect(await query('denied', false)).toBeUndefined()
  expect(complete).not.toHaveBeenCalled()
  expect(await query('one')).toBe('anotar projetos da Aurora')
  expect(await query('one')).toBeUndefined()
  setSystemTime(new Date(Date.now() + 11 * 60_000))
  expect(await query('one')).toBeUndefined()
  setSystemTime()
  expect(complete).toHaveBeenCalledTimes(1)
  expect(complete).toHaveBeenCalledWith(
    owner,
    expect.any(String),
    question,
    expect.any(AbortSignal),
    {
      routeId: muse.id,
      effort: 'low',
      maxTokens: 2048,
      zeroRetention: true,
      retry: { delaysMs: [] },
    },
  )
  expect(gatewayPayload({}, muse, 256, false, 'low')).toEqual({
    model: muse.route,
    max_tokens: 256,
    reasoning: { effort: 'low' },
  })
})

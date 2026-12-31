import { expect, mock, setSystemTime, test } from 'bun:test'

import { gatewayPayload } from '../ai-gateway-budget'

import { memoryModelCatalog, memoryRouteAllowed, selectHelper } from './model-config'
import { canNarrow, memoryQueryFallback, narrowedPhrase } from './model-query'
import { ownConnection } from './own-connection'

import type { MemoryChoice } from './model-config'
import type { LocalRuntimeInstance } from '@/lib/claude-code-preview/local-runtime-catalog'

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

function key(engine: Record<string, unknown>, local: Record<string, unknown> = {}) {
  return {
    id: 'runtime',
    provider: 'mexerica-engine',
    label: 'Key',
    status: 'active',
    kind: 'local',
    createdAt: '',
    local: {
      ownerUserId: owner.userId,
      deviceId: 'device',
      deviceLabel: 'Laptop',
      online: true,
      signedIn: true,
      engine: { origin: 'embedded', version: '1.0.0', kind: 'card', ...engine },
      ...local,
    },
  } as unknown as LocalRuntimeInstance
}
const openai = {
  company: 'openai',
  model: 'gpt-6.3-astra',
  models: ['gpt-6.3-astra', 'gpt-6-luna'],
}
const inUse = { ...ownConnection(key(openai), owner.userId)!, inUse: true as const }

test('the person’s choice always wins, Local included', () => {
  expect(catalog.map((row) => row.id)).toEqual(['other', muse.id])
  expect(selectHelper(null, catalog, [inUse])).toBeUndefined()
  expect(selectHelper({ routeId: muse.id, effort: 'medium' }, catalog, [inUse])).toMatchObject({
    route: { id: muse.id },
    effort: 'medium',
  })
  const picked = { runtimeId: 'runtime', model: 'gpt-6.3-astra' }

  expect(selectHelper(picked, catalog, [inUse])).toEqual({ own: picked })
})

test('with no choice, the key in use helps; without one, the model Mexerica pays for', () => {
  expect(selectHelper(undefined, catalog, [inUse])).toEqual({
    own: { runtimeId: 'runtime', model: 'gpt-6-luna' },
  })
  const { inUse: _used, ...unused } = inUse

  for (const connections of [[], [unused]])
    expect(selectHelper(undefined, catalog, connections)).toMatchObject({
      route: { id: muse.id, recommended: true },
      effort: 'low',
    })
  expect(selectHelper(undefined, [], [])).toBeUndefined()
})

test('a choice that is gone or offline is never replaced by another company', () => {
  const offline = { ...inUse, online: false }
  const gone: MemoryChoice[] = [
    { routeId: 'gone', effort: 'low' },
    { routeId: 'other', effort: 'high' },
    { runtimeId: 'gone', model: 'gpt-6-luna' },
    { runtimeId: 'runtime', model: 'gone' },
  ]

  for (const choice of gone) expect(selectHelper(choice, catalog, [inUse])).toBeUndefined()
  expect(selectHelper(undefined, catalog, [offline])).toBeUndefined()
  expect(
    selectHelper({ runtimeId: 'runtime', model: 'gpt-6-luna' }, catalog, [offline]),
  ).toBeUndefined()
})

test('a key that is not ready keeps its place, and no other company gets the phrase', () => {
  const spare = {
    ...ownConnection(key({ company: 'xai', model: 'grok-4' }), owner.userId)!,
    runtimeId: 'spare',
  }

  for (const waiting of [
    key(openai, { signedIn: false }),
    key({ ...openai, profileMissing: true }),
    key({ ...openai, profileMissing: true }, { signedIn: false }),
  ]) {
    const own = { ...ownConnection(waiting, owner.userId)!, inUse: true as const }

    expect(own).toMatchObject({ company: 'openai', online: false })
    for (const connections of [[own], [own, spare], [spare, own]])
      expect(selectHelper(undefined, catalog, connections)).toBeUndefined()
  }
})

test('a dear model gives way to the cheapest of the same company, and says so', () => {
  const found = (engine: Record<string, unknown>) => ownConnection(key(engine), owner.userId)

  expect(found(openai)).toMatchObject({ model: 'gpt-6-luna', insteadOf: 'gpt-6.3-astra' })
  expect(found({ ...openai, model: 'gpt-6-luna' })?.insteadOf).toBeUndefined()
  expect(found({ company: 'anthropic', model: 'claude-opus-5-6' })).toMatchObject({
    model: 'claude-opus-5-6',
  })
  expect(
    found({
      company: 'openrouter',
      model: 'anthropic/claude-opus-5.6',
      models: ['anthropic/claude-opus-5.6', 'anthropic/claude-haiku-4.5', 'openai/gpt-6-luna'],
    }),
  ).toMatchObject({ model: 'anthropic/claude-haiku-4.5', insteadOf: 'anthropic/claude-opus-5.6' })
})

test('only the person’s own key, of a company that does not train on what it receives', () => {
  const refused = [
    key({ company: 'deepseek', model: 'deepseek-chat' }),
    key({ company: 'google', model: 'gemini-4-hydrogen' }),
    key({ model: 'any' }),
    key({ company: 'openrouter', model: 'deepseek/deepseek-v4.1-flash' }),
    key({ company: 'openrouter', model: 'openai/gpt-oss:free' }),
    key({ ...openai, kind: 'managed' }),
    key(openai, { ownerUserId: 'teammate' }),
    key(openai, { shared: { level: 'full' } }),
    { ...key(openai), provider: 'claude-code' } as LocalRuntimeInstance,
  ]

  for (const instance of refused) expect(ownConnection(instance, owner.userId)).toBeUndefined()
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
    connections: async () => [],
    mayLeave: async () => mayLeave,
    complete,
    askOwn: mock(async () => null),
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
      allowed: memoryRouteAllowed(true),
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

test('the person’s own key gets one question, the same filters, and no second company on failure', async () => {
  const complete = mock(async () => 'anotar projetos da Aurora')
  let answer: string | null = 'anotar projetos da Aurora'
  const askOwn = mock(async () => answer)
  const deps = {
    catalog: async () => catalog,
    connections: async () => [inUse],
    saved: async () => ({ ...prefs, memoryModel: undefined }),
    mayLeave: async () => true,
    complete,
    askOwn,
  }
  const ask = (id: string, question = 'onde prefiro anotar projetos da Aurora') =>
    memoryQueryFallback(owner, 'own', id, question, async () => true, deps)

  expect(await ask('own-1')).toBe('anotar projetos da Aurora')
  expect((askOwn.mock.calls[0] as unknown[]).slice(0, 3)).toEqual([
    owner,
    'own',
    { runtimeId: 'runtime', model: 'gpt-6-luna' },
  ])
  expect(await ask('own-2', 'tratamento de depressão do meu filho')).toBeUndefined()
  expect(askOwn).toHaveBeenCalledTimes(1)
  answer = null
  expect(await ask('own-3')).toBeUndefined()
  expect(await ask('own-3')).toBeUndefined()
  expect(askOwn).toHaveBeenCalledTimes(2)
  expect(complete).not.toHaveBeenCalled()
})

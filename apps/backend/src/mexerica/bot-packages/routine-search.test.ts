import { readFileSync } from 'node:fs'

import { expect, mock, test } from 'bun:test'

import { WebSearchError } from '../websearch/engine'

import { PRIVATE, TEAM } from './private-data.fixture'
import { guardRoutineSearch, packageWords, routineWebNote, routineWebTools } from './routine-search'

import type { WebSearchEngine } from '../websearch/engine'

const files = JSON.parse(
  readFileSync(
    new URL(
      '../../../../desktop/electron/mexerica/bot-packages/packages/gestao-tributaria-br/files.json',
      import.meta.url,
    ),
    'utf8',
  ),
) as Record<string, string>
const skill = (...texts: string[]) => ({
  key: 'all',
  version: '1',
  description: '',
  needs: [],
  files: texts.map((text) => ({ path: 'SKILL.md', text })),
})
const words = packageWords({ skills: [skill(...Object.values(files))] })
const page = 'https://www.in.gov.br/web/dou/-/ato-divulgado-912345678'

function routine() {
  const sent: string[] = []
  const answer = { provider: 'test', tier: 'free' as const, attempts: [], costUsd: 0, note: '' }
  const engine: WebSearchEngine = {
    search: mock(async ({ query }) => {
      sent.push(query)

      return {
        ...answer,
        query,
        injectionSignalsDetected: false,
        items: [{ title: 'DOU', url: page, snippet: '', domain: 'in.gov.br' }],
      }
    }),
    fetchPage: mock(async ({ url }) => {
      sent.push(url)

      return {
        ...answer,
        injectionSignalsDetected: false,
        page: { url, finalUrl: url, title: '', text: '', contentType: '', truncated: false },
      }
    }),
    searchSocial: mock(() => Promise.reject(new Error('not offered'))),
  }
  const guard = guardRoutineSearch(engine, async () => ({ words, teamName: TEAM }))
  const scope = { userId: 'ana', sessionId: 'bot', turnKey: crypto.randomUUID() }

  return {
    sent,
    search: (query: string) => guard.search({ query }, scope),
    open: (url: string) => guard.fetchPage({ url }, scope),
  }
}

const refusal = async (run: Promise<unknown>) => {
  const error = await run.then(
    () => null,
    (thrown: unknown) => thrown,
  )

  expect(error).toBeInstanceOf(WebSearchError)

  return error as WebSearchError
}

const ROUTINES = [
  [
    'Mudanças tributárias e editais',
    'Resolução CGSN 200 reforma tributária IBS CBS efeitos vigência 2026',
  ],
  ['PGFN, julgados e oportunidades', 'edital PGDAU transação Simples Nacional dezembro 2026'],
  ['Importações e regras por produto', 'alteração NCM TEC defesa comercial China luminárias 2026'],
] as const

for (const [name, general] of ROUTINES)
  test(`${name}: private data never leaves, and the general search goes on`, async () => {
    const run = routine()

    for (const value of Object.values(PRIVATE)) {
      const error = await refusal(run.search(`${general} ${value}`))

      expect(error.code).toBe('private_data_refused')
      expect(error.message).not.toContain(value)
    }
    expect(run.sent).toEqual([])
    expect((await run.search(general)).items).toHaveLength(1)
    expect(run.sent).toEqual([general])
  })

test('the words of the team name are public, but not the name', () => {
  for (const word of ['mercadoria', 'nacional'])
    expect([...packageWords({ skills: [skill(word)] })].every((one) => words.has(one))).toBe(true)
})

test('dates, rules and norm numbers of the package still go', async () => {
  const run = routine()

  for (const query of ['Simples Nacional 31/12/2026', 'Decreto 70.235/1972 prazo', 'edital 9/2026'])
    await run.search(query)
  expect(run.sent).toHaveLength(3)
})

test('at most four years go in one search or address, counted inside dates too', async () => {
  const run = routine()
  const years = 'Simples Nacional 2023, prazo 2024, edital 2025 e multa 2026'

  await run.search(years)
  for (const query of [`${years} no prazo 2027`, `${years} no edital 31/12/2026`])
    await refusal(run.search(query))
  await refusal(run.open('https://www.gov.br/simples/2011/2022/2033/2018/2001'))
  expect(run.sent).toEqual([years])
})

test('an address cannot carry private data either', async () => {
  const run = routine()

  for (const url of [
    'https://www.google.com/search?q=Lumiarte+Decora%C3%A7%C3%B5es',
    'https://example.com/11222333000181',
    'https://example.com/simples#R%24%2048.350,27',
    'https://ana:secret@example.com/',
    'https://11222333000181.example.com/',
    'https://lumiarte-decoracoes.example.com/',
    'https://www.gov.br:48350/',
    'https://www.gov.br/%2531%2531',
    'https://example.com/%E0%A4%A',
    page,
  ])
    await refusal(run.open(url))
  expect(run.sent).toEqual([])
  await run.open('https://www.gov.br/receitafederal/pt-br/assuntos/simples-nacional')
  await run.search(ROUTINES[0][1])
  await run.open(page)
  expect(run.sent).toHaveLength(3)
})

test('nothing leaves when the package or the team cannot be read', async () => {
  const search = mock(() => Promise.reject(new Error('must not run')))
  const engine = { search, fetchPage: search, searchSocial: search }
  const scope = { userId: 'ana', sessionId: 'bot', turnKey: 'unread' }
  const guard = guardRoutineSearch(engine, () => Promise.reject(new Error('unread')))

  await expect(guard.search({ query: 'simples nacional' }, scope)).rejects.toThrow('unread')
  expect(search).not.toHaveBeenCalled()
})

test('search is offered, and its absence told, by what this server has on', () => {
  const settings = {
    enabled: true,
    turnCapUsd: 0,
    taskCapUsd: 0,
    maxCallsPerTurn: 8,
    timeoutMs: 1000,
    maxResponseBytes: 1000,
    blockedDomains: [],
    allowedDomains: [],
    enabledRecipes: [] as string[],
    paidFallback: false,
    keys: {} as { brave?: string },
  }

  expect(routineWebTools({ ...settings, enabled: false })).toEqual([])
  expect(routineWebTools(settings)).toEqual(['web_fetch'])
  expect(routineWebTools({ ...settings, paidFallback: true })).toEqual(['web_fetch'])
  expect(routineWebTools({ ...settings, paidFallback: true, keys: { brave: 'k' } })).toEqual([
    'web_search',
    'web_fetch',
  ])
  expect(routineWebTools({ ...settings, enabledRecipes: ['exa-public'] })).toContain('web_search')
  for (const available of [[], ['web_fetch']])
    expect(routineWebNote(available, false)).toContain('did not search the internet')
  expect(routineWebNote(['web_search', 'web_fetch'], false)).toContain('general terms only')
  expect(routineWebNote([], true)).toMatch(/use research_search, with general terms only/)
})

import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, createRef, useState } from 'react'

import type { SearchFilter } from '../searchFilter'
import type { SourceTarget } from './types'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const hidden = new Set<string>()

mock.module('../../../lib/searchAnalytics', () => ({ trackSearch: () => {} }))
mock.module('../../areas/visibility', () => ({ hiddenAreas: () => hidden }))
mock.module('../../../components/session-search/useSearchResults', () => ({
  useSearchResults: () => ({
    sessions: [],
    people: [],
    loading: false,
    error: false,
    recent: false,
    hasMore: false,
    loadingMore: false,
    loadMore: () => Promise.resolve(),
    retry: () => {},
  }),
}))
mock.module('../../../views/inbox/useInboxQuestions', () => ({ useInboxQuestions: () => [] }))
mock.module('../../../components/agent/AgentAvatar', () => ({ AgentAvatar: () => null }))
mock.module('../../../components/channels/channelParts', () => ({ ChatIcon: () => null }))

const { SearchResults } = await import('../../../components/session-search/SearchResults')
const { queryClient } = await import('../../../lib/query/client')
const { SearchFilterChips } = await import('../SearchFilterChips')
const { useSearchSources } = await import('../useSearchSources')
const { searchSource } = await import('./searches')
const { createRoot } = await import('react-dom/client')

const at = '2026-12-21T12:00:00Z'
const ok = (value: unknown) => ({ ok: true, value })
const refused = (status: number) => ({ ok: false, status, message: 'refused' })
const who = { teamId: 't1', userId: 'u1' }

type Op = { kind: string; wiki?: boolean }
let calls: string[] = []
let drive: (op: Op) => unknown
let memories: () => unknown
let files: () => unknown
let notes: (op: Op) => unknown

const page = (id: string) => ({ id, title: `Frete ${id}`, folder: 'Guias', updatedAt: at })
const note = (id: string, archived = false) => ({
  id,
  title: `Nota de frete ${id}`,
  preview: '',
  updatedAt: at,
  archived,
})

Object.assign(dom, {
  api: {
    apiUrlSync: () => 'https://example.invalid',
    mexericaSearchMessages: () => Promise.resolve(refused(404)),
    mexericaDrive: async (_team: string, op: Op) => {
      calls.push(`drive:${op.kind}${op.wiki ? ':wiki' : ''}`)

      return op.kind === 'capabilities' ? ok({ botStorageDocuments: true }) : drive(op)
    },
    mexericaSearchMemories: async () => memories(),
    mexericaProjects: async () => files(),
    mexericaPersonalNotes: async (_scope: unknown, op: Op) => {
      calls.push(`notes:${op.kind}`)

      return notes(op)
    },
    teamSkillsGetManifest: async (_team: string, scope: string) => ({
      skills: [{ name: `frete-${scope}`, description: 'Calcula' }, { name: 'outra' }],
    }),
  },
})

const input = createRef<HTMLInputElement>()
const opened: SourceTarget[] = []

function Search({ query }: { query: string }) {
  const [filter, setFilter] = useState<SearchFilter>('all')
  const { sources, tallies, setTally } = useSearchSources({ ...who, query, enabled: true })

  return createElement(
    'div',
    null,
    createElement('input', { ref: input }),
    createElement(SearchFilterChips, { filter, tallies, onFilter: setFilter }),
    createElement(SearchResults, {
      ...who,
      teamName: 'Time',
      mode: 'sessions',
      query,
      owner: null,
      filter,
      sources,
      inputRef: input,
      pending: false,
      loadPeople: () => Promise.resolve([]),
      onChoosePerson: () => {},
      onOpen: () => {},
      onCommand: () => {},
      onOpenSource: (target) => opened.push(target),
      onFilter: setFilter,
      onTally: setTally,
    }),
  )
}

async function show(query: string) {
  const host = dom.document.createElement('div')

  dom.document.body.append(host)
  const root = createRoot(host as unknown as HTMLElement)

  await act(async () => {
    root.render(createElement(Search, { query }))
    await new Promise((resolve) => setTimeout(resolve, 30))
  })
  const chips = () =>
    [...host.querySelectorAll('[role=group][aria-label="Filter results"] button')].map(
      (chip) => chip.textContent,
    )

  return { host, chips, close: () => act(() => root.unmount()) }
}

beforeEach(() => {
  dom.document.body.innerHTML = ''
  queryClient.clear()
  hidden.clear()
  calls = []
  opened.length = 0
  drive = (op) =>
    ok(
      op.wiki
        ? { total: 0, unread: 3, items: [] }
        : { total: 7, unread: 0, items: [1, 2, 3, 4, 5, 6, 7].map((n) => page(`d${String(n)}`)) },
    )
  memories = () =>
    ok({
      items: [{ id: 'm1', scope: 'team', title: '', snippet: 'O frete é grátis', updatedAt: at }],
      hasMore: true,
    })
  files = () =>
    ok({
      hits: [{ projectId: 'p1', project: 'Loja', path: 'docs/a.md', line: 2, text: 'frete' }],
      more: false,
      partial: true,
      away: ['Longe'],
    })
  notes = (op) =>
    ok(
      op.kind === 'capability'
        ? { personalNotes: true, version: 1 }
        : { notes: [note('n1'), note('n2', true)] },
    )
})

test('each source has its count, a few rows, and what it did not look at', async () => {
  const { host, chips, close } = await show('frete')

  assert.deepEqual(chips().slice(5), ['Documents7', 'Files1', 'Memories1+', 'Skills2', 'Notes1'])
  const text = host.textContent ?? ''

  assert.ok(text.includes('Frete d5') && !text.includes('Frete d6'))
  assert.ok(text.includes('Wiki pages searched only by title: 3'))
  assert.ok(text.includes('Some project files were not searched.'))
  assert.ok(text.includes('Not on this computer, so not searched: Longe'))
  assert.ok(!text.includes('No Agents or tasks found'))

  const all = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Show all')

  await act(async () => all?.click())
  assert.ok(host.textContent?.includes('Frete d7'))
  assert.ok(!host.textContent?.includes('grátis'))
  assert.equal(chips().length, 10)
  await close()
})

test('a source that fails is named and leaves the others alone', async () => {
  drive = (op) => (op.wiki ? refused(503) : ok({ total: 1, unread: 0, items: [page('d1')] }))
  const { host, close } = await show('frete')

  assert.ok(host.textContent?.includes('Did not answer, so not searched: Wiki'))
  assert.ok(host.textContent?.includes('Frete d1'))
  await close()
})

test('nothing found where a source failed is not told as nothing found', async () => {
  drive = () => refused(503)
  const { host, close } = await show('xyz')

  assert.ok(!/No Agents or tasks found|No results/u.test(host.textContent ?? ''))
  await close()
})

test('an older server without the routes shows no source and no error', async () => {
  drive = () => refused(404)
  memories = () => refused(404)
  files = () => refused(404)
  notes = () => refused(404)
  const { host, chips, close } = await show('frete')

  assert.deepEqual(chips().slice(5), ['Skills2'])
  assert.ok(!host.textContent?.includes('Did not answer'))
  await close()
})

test('with Notes hidden its notes are never asked for', async () => {
  hidden.add('notes')
  assert.equal(await searchSource('notes', who, 'frete'), null)
  assert.deepEqual(calls, [])
})

test('one character searches nothing', async () => {
  const { close } = await show('f')

  assert.deepEqual(calls, [])
  await close()
})

test('a source that never answers counts as not answering', async () => {
  memories = () => new Promise(() => {})
  await assert.rejects(searchSource('memories', who, 'frete', 20))
})

test('the arrows reach every source and Enter opens the row chosen', async () => {
  const { close } = await show('frete')
  const press = (key: string) =>
    act(async () => {
      input.current?.dispatchEvent(
        new dom.KeyboardEvent('keydown', { key, bubbles: true }) as unknown as Event,
      )
    })

  await press('Enter')
  await press('ArrowUp')
  await press('Enter')
  assert.deepEqual(opened, [
    { kind: 'documents', id: 'd1' },
    { kind: 'notes', id: 'n1' },
  ])
  await close()
})

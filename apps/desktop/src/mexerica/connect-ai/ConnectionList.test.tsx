import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { RuntimeQuota } from '../../types/runtime'

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  localStorage: { getItem: () => 'en', setItem: () => {} },
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

const fallbacks: Record<string, string> = { c: 'a' }
const puts = mock(async (_team: string, runtimeId: string, next: string | null) => {
  if (next) fallbacks[runtimeId] = next
  else delete fallbacks[runtimeId]

  return { runtimeId, fallbackRuntimeId: next }
})

Object.assign(dom, {
  api: {
    atlasGetRuntimeFallback: async () => ({ fallbacks: { ...fallbacks } }),
    atlasPutRuntimeFallback: puts,
    // A server from before the default model: the list shows no picker.
    mexericaTeamDefaultModel: async () => null,
    atlasListTeamMembers: async () => [],
  },
})

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { ConnectionList } = await import('./ConnectionList')
const { runtimeFallbackQuery } = await import('../../lib/query/runtime')

const row = (runtimeId: string) => ({
  runtimeId,
  label: `AI ${runtimeId}`,
  detail: '',
  logo: null,
  eligibility: 'ready' as const,
})
const quota: RuntimeQuota = {
  runtimeId: 'b',
  provider: 'claude-code',
  fetchedAt: '2026-12-18T00:00:00Z',
  available: true,
  windows: [
    { id: 'five', label: '5-hour', usedPercent: 43, resetsAt: null },
    { id: 'week', label: 'Weekly', usedPercent: 81.4, resetsAt: null },
  ],
}

test('the list follows the team fallback chain, shows what is left, and moving, adding or removing saves the chain', async () => {
  const node = dom.document.createElement('div')
  const root = createRoot(node as unknown as HTMLElement)
  const names = () =>
    [...node.querySelectorAll('ol > li')].map((li) => li.querySelector('span span')?.textContent)
  const outside = () =>
    [...node.querySelectorAll('ul > li')].map((li) => li.querySelector('span span')?.textContent)
  const calls = () => puts.mock.calls.map(([, id, next]) => [id, next])
  const settle = async (run: () => void) => {
    await act(async () => run())
    await act(async () => queryClient.refetchQueries())
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)))
  }
  const button = (label: string) =>
    node.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)

  dom.document.body.append(node)
  try {
    await act(async () =>
      root.render(
        <ConnectionList
          rows={['a', 'b', 'c'].map(row)}
          quotas={new Map([['b', quota]])}
          canAdd
          teamId="team"
          saving={false}
          bare
          empty={false}
          notice={null}
          onAdd={() => {}}
        />,
      ),
    )
    await act(async () => queryClient.refetchQueries())
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)))
    assert.deepEqual(names(), ['AI c', 'AI a'])
    assert.deepEqual(outside(), ['AI b'])
    assert.match(node.textContent ?? '', /5h: 57% left/)
    assert.match(node.textContent ?? '', /Week: 19% left/)
    assert.match(node.textContent ?? '', /applies to the whole team/)
    assert.equal(button('Move AI c up')?.disabled, true)
    assert.equal(button('Move AI a down')?.disabled, true)

    await settle(() => button('Add AI b to the order')?.click())
    assert.deepEqual(calls(), [['a', 'b']])
    assert.deepEqual(names(), ['AI c', 'AI a', 'AI b'])
    assert.deepEqual(outside(), [])

    puts.mockClear()
    await settle(() => button('Move AI b up')?.click())
    assert.deepEqual(calls(), [
      ['c', 'b'],
      ['b', 'a'],
      ['a', null],
    ])
    assert.deepEqual(fallbacks, { c: 'b', b: 'a' })
    // Agents › Fallback reads this same team query, so both show the new chain.
    assert.deepEqual(queryClient.getQueryData(runtimeFallbackQuery('team').queryKey), {
      c: 'b',
      b: 'a',
    })
    assert.deepEqual(names(), ['AI c', 'AI b', 'AI a'])

    puts.mockClear()
    await settle(() => button('Remove AI b from the order')?.click())
    assert.deepEqual(calls(), [
      ['c', 'a'],
      ['b', null],
    ])
    assert.deepEqual(fallbacks, { c: 'a' })
    assert.deepEqual(names(), ['AI c', 'AI a'])
    assert.deepEqual(outside(), ['AI b'])
  } finally {
    await act(async () => root.unmount())
    node.remove()
    queryClient.clear()
  }
})

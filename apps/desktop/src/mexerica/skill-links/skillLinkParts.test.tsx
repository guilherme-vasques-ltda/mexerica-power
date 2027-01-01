import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { SkillLink } from './contract'
import type { TeamSkillSummary } from '../../api'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  localStorage: { getItem: () => null, setItem: () => {} },
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const link: SkillLink = {
  name: 'invoices',
  repo: 'example/skills',
  ref: null,
  path: 'skills/invoices',
  commitSha: 'a'.repeat(40),
  fromPack: false,
  mode: 'notify',
  update: null,
  missing: false,
  checkedAt: null,
}
let stored: SkillLink[] = []

Object.assign(dom, {
  api: {
    mexericaSkillLinkCapabilities: async () => true,
    mexericaSkillLinks: async () => stored,
  },
})

const { createRoot } = await import('react-dom/client')
const { useSkillLinkParts } = await import('./skillLinkParts')
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)))

test('a skill installed from GitHub shows its source at once', async () => {
  const shown: (string | null)[] = []
  let show: (name: string | null) => void = () => {}

  function Origin() {
    const parts = useSkillLinkParts('team', 'team', { canEdit: true, canDelete: true }, (name) =>
      shown.push(name),
    )
    const origin = parts.columns().find((column) => column.key === 'mexerica-origin')

    show = parts.show

    return <p>{origin?.render?.({ name: 'invoices' } as TeamSkillSummary)}</p>
  }

  const node = dom.document.createElement('div') as unknown as HTMLElement
  const root = createRoot(node)
  const client = new QueryClient()

  await act(() =>
    root.render(
      <QueryClientProvider client={client}>
        <Origin />
      </QueryClientProvider>,
    ),
  )
  await settle()
  assert.equal(node.textContent, 'Added here')

  stored = [link]
  await act(async () => show('invoices'))
  await settle()
  assert.equal(node.textContent, 'example/skills')
  assert.deepEqual(shown, ['invoices'])
  await act(() => root.unmount())
  client.clear()
})

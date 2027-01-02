import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { SessionResource, SessionResourcesResponse } from '../../api/session-resource-types'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom)) {
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: Reflect.get(dom, key),
    })
}
Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: dom })
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.navigator })
dom.localStorage.setItem('nuphos.locale', 'en')
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const { createRoot } = await import('react-dom/client')

const pull = (extra: Partial<SessionResource> = {}): SessionResource => ({
  id: 'r1',
  provider: 'github',
  title: 'Fix the menu colors',
  url: 'https://github.com/acme/app/pull/12',
  state: 'open',
  number: 12,
  linkedAt: '2026-12-20T10:00:00.000Z',
  watch: { enabled: true, status: 'fixing', attempts: 1 },
  ...extra,
})

let listed: SessionResourcesResponse = { resources: [], canManage: true }
let saveFails = false
const saved: unknown[][] = []
const errors: string[] = []
const real = await import('../../api')

mock.module('../../api', () => ({
  ...real,
  api: {
    ...real.api,
    agentGetSessionResources: async () => listed,
    agentSetSessionResourceWatch: async (...args: unknown[]) => {
      saved.push(args)
      if (saveFails) throw new Error('refused')
      const enabled = args[3] as boolean

      return {
        resource: pull({
          watch: { enabled, status: enabled ? 'watching' : 'paused', attempts: 0 },
        }),
      }
    },
  },
}))
mock.module('../../components/ui/toast', () => ({
  toast: { apiError: (message: string) => errors.push(message) },
}))
const { PrWatchPanel } = await import('./PrWatchPanel')

async function render() {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () =>
    root.render(createElement(PrWatchPanel, { sessionId: 's1', teamId: 'team' })),
  )

  return {
    text: () => container.textContent ?? '',
    reviews: () => [...container.querySelectorAll('a')],
    toggle: () => container.querySelector<HTMLButtonElement>('[role="switch"]'),
    close: async () => {
      await act(() => root.unmount())
      container.remove()
    },
  }
}

test('a linked PR shows its watch state and the owner switches it off', async () => {
  listed = {
    resources: [
      pull(),
      pull({ id: 'r2', number: 13, state: 'merged' }),
      pull({ id: 'r3', provider: 'linear', watch: undefined }),
    ],
    canManage: true,
  }
  saved.length = 0
  saveFails = false
  const view = await render()

  try {
    assert.match(view.text(), /#12 Fix the menu colors/)
    assert.match(view.text(), /Fixing a failure \(1\/3\)/)
    assert.doesNotMatch(view.text(), /#13/)
    assert.equal(view.toggle()?.getAttribute('aria-checked'), 'true')
    await act(async () => view.toggle()!.click())
    assert.deepEqual(saved, [['s1', 'team', 'r1', false]])
    assert.match(view.text(), /Review watch off/)
    assert.equal(view.toggle()?.getAttribute('aria-checked'), 'false')
  } finally {
    await view.close()
  }
})

test('someone who does not own the conversation reads the state without a switch', async () => {
  listed = {
    resources: [pull({ watch: { enabled: true, status: 'green', attempts: 0 } })],
    canManage: false,
  }
  const view = await render()

  try {
    assert.match(view.text(), /All green · ready to approve/)
    assert.equal(view.toggle(), null)
  } finally {
    await view.close()
  }
})

test('a failed change keeps the state and says what to do', async () => {
  listed = { resources: [pull()], canManage: true }
  saveFails = true
  errors.length = 0
  const view = await render()

  try {
    await act(async () => view.toggle()!.click())
    assert.deepEqual(errors, ['Could not change the review watch. Try again.'])
    assert.match(view.text(), /Fixing a failure \(1\/3\)/)
  } finally {
    saveFails = false
    await view.close()
  }
})

test('no section shows without a watched pull request or on an older server', async () => {
  listed = { resources: [pull({ watch: undefined })], canManage: true }
  const view = await render()

  try {
    assert.equal(view.text(), '')
  } finally {
    await view.close()
  }
})

test('each review links directly to its own PR, independently of watch permissions', async () => {
  listed = {
    resources: [
      pull({ repository: 'ACME/app', watch: { enabled: true, status: 'paused', attempts: 3 } }),
      pull({ id: 'r2', number: 42, url: 'https://github.com/acme/site/pull/42' }),
    ],
    canManage: false,
  }
  const view = await render()

  try {
    const links = view.reviews()

    assert.deepEqual(
      links.map((a) => a.href),
      listed.resources.map((r) => r.url),
    )
    assert.equal(links[0]?.textContent, '#12 Fix the menu colors')
    assert.equal(links[0]?.target, '_blank')
    assert.equal(links[0]?.rel, 'noopener noreferrer')
    links[0]?.focus()
    assert.equal(dom.document.activeElement, links[0])
    assert.equal(view.toggle(), null)
  } finally {
    await view.close()
  }
})

test('an invalid or mismatched target keeps the title and switch but never offers a link', async () => {
  listed = {
    resources: [
      pull({ repository: 'other/app' }),
      pull({ id: 'r2', number: 13 }),
      pull({ id: 'r3', url: 'https://github.com/acme/app/issues/12' }),
      pull({ id: 'r4', url: 'https://github.com.example.org/acme/app/pull/12' }),
      pull({ id: 'r5', url: 'https://user@github.com/acme/app/pull/12' }),
      pull({ id: 'r6', url: 'not a link' }),
    ],
    canManage: true,
  }
  const view = await render()

  try {
    assert.equal(view.reviews().length, 0)
    assert.match(view.text(), /#13 Fix the menu colors/)
    assert.ok(view.toggle())
  } finally {
    await view.close()
  }
})

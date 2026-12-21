import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { RuntimeQuota } from '../../types/runtime'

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

const { RuntimeUsageSection } = await import('./RuntimeOverview')
const { createRoot } = await import('react-dom/client')

const unavailable: RuntimeQuota = {
  runtimeId: 'rt-1',
  provider: 'claude-code',
  fetchedAt: '2026-12-20T10:00:00Z',
  available: false,
  reason: 'No usage windows reported',
  windows: [],
}

async function render(quota: RuntimeQuota) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  try {
    await act(() => root.render(createElement(RuntimeUsageSection, { quota })))
    const link = container.querySelector('a')

    return {
      text: container.textContent ?? '',
      href: link?.getAttribute('href') ?? null,
      target: link?.getAttribute('target') ?? null,
    }
  } finally {
    await act(() => root.unmount())
  }
}

test('a long-lived Claude sign-in says why and links to Claude’s own usage page', async () => {
  const { text, href, target } = await render({
    ...unavailable,
    usageUnavailable: 'unsupported-credential',
  })

  assert.match(text, /Claude doesn’t report plan usage for a long-lived access code or an API key/u)
  assert.match(text, /Check usage on Claude/u)
  assert.equal(href, 'https://claude.ai/settings/usage')
  assert.equal(target, '_blank')
  assert.doesNotMatch(text, /No usage windows reported/u)
})

test('an older server without the marker reads Not reported, with no link', async () => {
  const { text, href } = await render(unavailable)

  assert.match(text, /Not reported/u)
  assert.doesNotMatch(text, /No usage windows reported|Check usage on Claude/u)
  assert.equal(href, null)
})

test('another provider never gets the Claude link', async () => {
  const { href } = await render({
    ...unavailable,
    provider: 'codex',
    usageUnavailable: 'unsupported-credential',
  })

  assert.equal(href, null)
})

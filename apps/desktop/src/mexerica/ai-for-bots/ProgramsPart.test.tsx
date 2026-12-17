import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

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

// Fictitious programs: nothing here runs or reads a real one.
const found = {
  enabled: true,
  checking: false,
  scanning: false,
  scannedAt: '2026-12-17T12:00:00.000Z',
  engines: [
    { provider: 'opencode', name: 'OpenCode', version: '2.5.1', status: 'current' },
    { provider: 'codex', name: 'Codex', version: '0.160.0', status: 'failed' },
  ],
}
const none = { enabled: true, checking: false, scanning: false, engines: [] }
let scanned: typeof found | typeof none = found
let local: unknown = null
const calls: string[] = []

Reflect.set(dom, 'api', {
  mexericaEngineUpdates: () => Promise.resolve(none),
  onMexericaEngineUpdates: () => () => {},
  mexericaEngineUpdatesScan: () => {
    calls.push('scan')

    return Promise.resolve(scanned)
  },
  mexericaEngineUpdatesEnable: (enabled: boolean) => {
    calls.push(`enable:${String(enabled)}`)

    return Promise.resolve({ ...scanned, enabled })
  },
  mexericaEngineUpdatesRetry: (provider: string) => {
    calls.push(`retry:${provider}`)

    return Promise.resolve(scanned)
  },
  localRuntimeRefresh: () => {
    calls.push('refresh')

    return Promise.resolve(local)
  },
  localRuntimeAdopt: (provider: string) => {
    calls.push(`adopt:${provider}`)

    return Promise.resolve(local)
  },
})
mock.module('../../hooks/useLocalRuntimeState', () => ({ useLocalRuntimeState: () => local }))

const { ProgramsPart } = await import('./ProgramsPart')
const { setEngineUpdates } = await import('../engine-updates/use-engine-updates')
const { createRoot } = await import('react-dom/client')

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
const click = (element: Element | undefined | null) =>
  act(async () => {
    element?.dispatchEvent(new dom.MouseEvent('click', { bubbles: true }) as unknown as Event)
    await settle()
  })

async function render(onOpenThisComputer = () => {}) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => {
    root.render(createElement(ProgramsPart, { onOpenThisComputer }))
    await settle()
  })

  return {
    container,
    buttons: () => [...container.querySelectorAll('button')],
    done: async () => {
      await act(() => root.unmount())
      container.remove()
    },
  }
}

test('opening the screen looks at once, and each program shows its version and state', async () => {
  calls.length = 0
  scanned = found
  setEngineUpdates(none)
  const view = await render()

  try {
    // Only the look that runs with the minimal environment; the runtime is not asked again.
    assert.deepEqual(calls, ['scan'])
    const rows = [...view.container.querySelectorAll('li')].map((row) => row.textContent)

    assert.match(rows[0] ?? '', /Codex.*version 0\.160\.0.*Could not update Codex.*Try again/)
    assert.match(rows[1] ?? '', /OpenCode.*version 2\.5\.1/)
    assert.doesNotMatch(view.container.textContent, /Nuphos|engine|motor/i)
    await click(view.buttons().find((b) => b.textContent === 'Try again'))
    await click(view.container.querySelector('[role="switch"]'))
    assert.ok(calls.includes('retry:codex'))
    assert.ok(calls.includes('enable:false'))
  } finally {
    await view.done()
  }
})

test('with nothing found it says so in plain words, and Look again looks again', async () => {
  calls.length = 0
  scanned = none
  setEngineUpdates(none)
  const view = await render()

  try {
    assert.match(view.container.textContent, /We found no AI program on this computer/)
    calls.length = 0
    await click(view.buttons().find((b) => b.textContent === 'Look again'))
    assert.deepEqual(calls, ['scan'])
  } finally {
    await view.done()
  }
})

test('a signed-in program offers Use this, which adds it only after confirming', async () => {
  calls.length = 0
  scanned = none
  setEngineUpdates(none)
  local = {
    agents: {
      'claude-code': {
        adopted: false,
        cli: { installed: true, path: '/fake/claude', version: '2.4.1', loggedIn: true },
      },
      opencode: {
        adopted: false,
        cli: { installed: true, path: '/fake/opencode', version: '1.21.3', loggedIn: true },
      },
    },
  }
  let opened = 0
  const view = await render(() => {
    opened += 1
  })

  try {
    const use = view.buttons().filter((b) => b.textContent === 'Use this')

    assert.equal(use.length, 2)
    await click(use[0])
    assert.ok(!calls.some((call) => call.startsWith('adopt')), 'nothing before confirming')
    assert.match(dom.document.body.textContent, /Use Claude Code in your Bots\?/)
    const confirm = [...dom.document.body.querySelectorAll('button')].filter(
      (b) => b.textContent === 'Use this',
    )

    await click(confirm.at(-1))
    assert.ok(calls.includes('adopt:claude-code'))
    await click(use[1])
    assert.equal(opened, 1)
  } finally {
    local = null
    await view.done()
  }
})

import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { ReadOp, Scope } from './personal-capy-queries'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom)) {
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: Reflect.get(dom, key),
    })
}
Object.defineProperty(globalThis, 'window', { configurable: true, value: dom })
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.navigator })
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
dom.localStorage.setItem('nuphos.locale', 'en')
const { createRoot } = await import('react-dom/client')
const { trackCapyRead, useCapyHealth, useCapyRefused } = await import('./personal-capy-health')

const history = {
  kind: 'capy-history',
  captain: 'jam_example',
  projectId: 'orchard',
  revision: 'a'.repeat(64),
} as const
const catalog = { kind: 'capy-captains' } as const
const failure = (reason: string) =>
  new Error(
    `__ATLAS_API_ERROR__${JSON.stringify({ code: 'bridge_temporary', message: '', details: { reason } })}`,
  )

async function seen(teamId: string, op: ReadOp) {
  const scope: Scope = { teamId, userId: 'user', epoch: 1, connectionVersion: 0 }
  const view = { health: {} as ReturnType<typeof useCapyHealth>, refused: false }

  function Probe() {
    view.health = useCapyHealth(scope, op)
    view.refused = useCapyRefused(scope)

    return null
  }
  const root = createRoot(
    dom.document.createElement('div') as unknown as Parameters<typeof createRoot>[0],
  )

  await act(() => root.render(createElement(Probe)))

  return {
    view,
    start: (read: ReadOp = op) => trackCapyRead(scope, read),
    close: () => act(() => root.unmount()),
  }
}

test('a late failure does not speak over a newer success of the same read', async () => {
  const { view, start, close } = await seen('team-late-failure', history)

  await act(() => {
    const hung = start()

    start().succeeded({})
    hung.failed(failure('unreachable'))
  })
  assert.equal(view.health.failure, undefined)
  assert(view.health.lastSuccessAt)
  await close()
})

test('a newer no_access takes the key form away', async () => {
  const { view, start, close } = await seen('team-no-access', history)

  await act(() => start().failed(failure('key_refused')))
  assert.equal(view.refused, true)
  await act(() => start(catalog).failed(failure('no_access')))
  assert.equal(view.refused, false)
  await close()
})

test('a late success does not erase the failure of a newer attempt', async () => {
  const { view, start, close } = await seen('team-late-success', history)

  await act(() => {
    const hung = start()

    start().failed(failure('unreachable'))
    hung.succeeded({})
  })
  assert.equal(view.health.failure, 'unreachable')
  await close()
})

test('a late refused key does not reopen the form after a newer success', async () => {
  const { view, start, close } = await seen('team-late-refusal', history)

  for (const newer of [history, catalog]) {
    await act(() => {
      const hung = start()

      start(newer).succeeded({})
      hung.failed(failure('key_refused'))
    })
    assert.equal(view.refused, false, newer.kind)
  }
  await act(() => start().failed(failure('key_refused')))
  assert.equal(view.refused, true)
  await close()
})

import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { EngineUpdatesState, OpenCodeMoveResult } from '../engine-updates/contract'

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

const state = (version: string, openCodeMove?: EngineUpdatesState['openCodeMove']) => ({
  enabled: true,
  checking: false,
  scanning: false,
  engines: [
    { provider: 'opencode' as const, name: 'OpenCode', version, status: 'current' as const },
  ],
  ...(openCodeMove ? { openCodeMove } : {}),
})
let now: EngineUpdatesState = state('1.19.6', 'offered')
let answer: OpenCodeMoveResult = { ok: true }
let moves = 0

Reflect.set(dom, 'api', {
  mexericaEngineUpdates: () => Promise.resolve(now),
  mexericaEngineUpdatesScan: () => Promise.resolve(now),
  onMexericaEngineUpdates: () => () => {},
  mexericaOpenCodeMove: () => {
    moves++

    return Promise.resolve(answer)
  },
})

const { MoveToOpenCode2Button, OpenCode2Row } = await import('./MoveToOpenCode2')
const { setEngineUpdates } = await import('../engine-updates/use-engine-updates')
const { toastManager } = await import('../../components/ui/toast')
const { createRoot } = await import('react-dom/client')
const settle = () => new Promise((resolve) => setTimeout(resolve, 5))
const shown: { title?: unknown; description?: unknown }[] = []

toastManager.add = (toast) => {
  shown.push(toast)

  return 'toast'
}

async function render(component: () => React.ReactNode) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => {
    root.render(createElement(component))
    await settle()
  })

  return {
    container,
    show: (next: EngineUpdatesState) =>
      act(async () => {
        now = next
        setEngineUpdates(next)
        await settle()
      }),
    end: () => act(() => root.unmount()),
  }
}

const buttons = (named: string) =>
  [...dom.document.querySelectorAll('button')].filter((button) => button.textContent === named)
const press = (button: { click: () => void } | undefined) =>
  act(async () => {
    button?.click()
    await settle()
  })

test('OpenCode 1 offers the move, and nothing changes before the person agrees', async () => {
  const { container, show, end } = await render(OpenCode2Row)

  assert.match(container.textContent, /OpenCode 2 is available.*OpenCode 1\.19\.6/u)
  await press(buttons('Move to OpenCode 2')[0])
  assert.match(dom.document.body.textContent, /terminal of this computer/u)
  assert.match(dom.document.body.textContent, /only once/u)
  assert.match(dom.document.body.textContent, /go back to OpenCode 1/u)
  assert.equal(moves, 0)
  await press(buttons('Move to OpenCode 2').at(-1))
  assert.equal(moves, 1)
  assert.equal(shown.at(-1)?.title, 'This computer now uses OpenCode 2')

  await show(state('1.19.6', 'moving'))
  assert.ok(buttons('Moving to OpenCode 2…')[0]?.disabled)
  await show(state('1.19.6', 'waiting'))
  assert.match(container.textContent, /Waiting for the reply in progress to end/u)
  await show(state('2.7.0'))
  assert.match(container.textContent, /OpenCode 2\.7\.0.*already uses OpenCode 2/u)
  assert.equal(container.querySelectorAll('button').length, 0)
  await end()
})

test('a failure says OpenCode 1 is still here and why', async () => {
  now = state('1.19.6', 'offered')
  for (const [errorKind, why] of [
    ['network', /Check the internet/u],
    ['permission', /cannot change the folder/u],
  ] as const) {
    const { end } = await render(OpenCode2Row)

    answer = { ok: false, errorKind }
    await press(buttons('Move to OpenCode 2')[0])
    await press(buttons('Move to OpenCode 2').at(-1))
    assert.equal(shown.at(-1)?.title, 'Could not move to OpenCode 2')
    assert.match(String(shown.at(-1)?.description), why)
    await end()
  }
})

test('an OpenCode the app cannot replace, or none, shows nothing', async () => {
  for (const component of [OpenCode2Row, MoveToOpenCode2Button]) {
    now = state('1.19.6')
    const { container, end } = await render(component)

    assert.equal(container.textContent, '')
    await end()
  }
})

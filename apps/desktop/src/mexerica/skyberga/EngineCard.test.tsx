import assert from 'node:assert/strict'

import { afterEach, test } from 'bun:test'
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

const { EngineCard } = await import('./EngineCard')
const { engineLine } = await import('./engine-line.ts')
const { createRoot } = await import('react-dom/client')

type Status = Parameters<typeof engineLine>[0]

const mounted: { unmount: () => void }[] = []

afterEach(async () => {
  for (const root of mounted.splice(0)) await act(() => root.unmount())
  dom.document.body.innerHTML = ''
})

test('each engine state says its concrete reason, never a path (MEP-1078)', () => {
  const cases: [Status, RegExp, boolean][] = [
    [{ state: 'ready', version: '0.76.7' }, /Cua Driver 0\.76\.7.*ready/, false],
    [
      { state: 'permission', version: '0.76.7', missing: ['accessibility', 'screen'] },
      /not allowed Accessibility, Screen Recording/,
      true,
    ],
    [{ state: 'outdated', version: '0.73.0', required: '0.76.0' }, /0\.73\.0.*0\.76\.0/, true],
    [{ state: 'missing', looked: 'app' }, /not inside this copy/, true],
    [{ state: 'missing', looked: 'developer' }, /developer runtime folder/, true],
    [{ state: 'not_starting' }, /did not start/, true],
    [{ state: 'unsupported' }, /macOS and Windows only/, true],
    [null, /could not check/, true],
  ]

  for (const [status, text, problem] of cases) {
    const line = engineLine(status)

    assert.match(line.text, text)
    assert.equal(line.problem, problem)
    assert.doesNotMatch(line.text, /\/(Users|Applications|home)\b|[A-Z]:\\/)
  }
})

test('the card checks once, then shows the line as status or alert', async () => {
  const host = dom.document.createElement('div')

  dom.document.body.appendChild(host)
  const root = createRoot(host as unknown as HTMLElement)

  mounted.push(root)
  let calls = 0
  const engine = async () => {
    calls++

    return { state: 'ready', version: '0.76.7' } as const
  }

  await act(async () => root.render(createElement(EngineCard, { engine })))
  await act(async () => {})
  const line = host.querySelector('[role="status"]')

  assert.match(line?.textContent ?? '', /Cua Driver 0\.76\.7/)
  assert.equal(calls, 1)
  await act(async () =>
    root.render(
      createElement(EngineCard, { engine: async () => ({ state: 'not_starting' }) as const }),
    ),
  )
  await act(async () => {})
  assert.match(host.querySelector('[role="alert"]')?.textContent ?? '', /did not start/)
})

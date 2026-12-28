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

const rows = [
  { instanceId: 'ins-1', name: 'web', publicIp: '203.0.113.7', region: 'ap-tokyo' },
  { instanceId: 'ins-2', name: 'db', privateIp: '198.51.100.9', region: 'ap-seoul' },
].map((row) => ({ zone: '', instanceType: 'S5.MEDIUM4', state: 'RUNNING', ...row }))

mock.module('../useResourceList', () => ({
  useResourceList: () => ({ items: rows, loading: false, error: null }),
}))
mock.module('../../components/Table', () => ({
  Table: ({ rows: shown }: { rows: { name: string }[] }) => shown.map((row) => row.name).join(),
}))

const { TencentCvmInstancesView } = await import('./tencent-cvm')
const { createRoot } = await import('react-dom/client')

test('the instance search matches the address and the region too', async () => {
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)

  for (const [filter, name] of [
    ['203.0.113.7', 'web'],
    ['198.51.100.9', 'db'],
    ['seoul', 'db'],
  ] as const) {
    await act(() =>
      root.render(
        createElement(TencentCvmInstancesView, {
          loader: (() => Promise.resolve([])) as never,
          filter,
          refreshKey: 0,
          onCount: () => undefined,
        }),
      ),
    )
    assert.equal(container.textContent, name, filter)
  }
  await act(() => root.unmount())
})

import assert from 'node:assert/strict'

import { test } from 'bun:test'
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

let answer: Promise<unknown> = Promise.resolve({ issuer: 'https://one.example.com' })
const load = () => answer

Object.assign(dom, {
  api: {
    atlasGetAliyunOidcInfo: load,
    atlasGetVolcengineOidcInfo: load,
    atlasGetHuaweiOidcInfo: load,
  },
})

const { useBindAccountState, useBindDialogEffects } = await import('./use-bind-state')
const { createRoot } = await import('react-dom/client')

for (const [provider, field] of [
  ['aliyun', 'aliyunOidc'],
  ['volcengine', 'volcengineOidc'],
  ['huawei', 'huaweiOidc'],
] as const)
  test(`the ${provider} setup details of one team are gone once the team changes`, async () => {
    let state!: ReturnType<typeof useBindAccountState>

    function Probe({ teamId }: { teamId: string }) {
      state = useBindAccountState(provider)
      useBindDialogEffects(state, true, teamId)

      return null
    }
    const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)

    answer = Promise.resolve({ issuer: 'https://one.example.com' })
    await act(async () => root.render(createElement(Probe, { teamId: 'one' })))
    assert.ok(state[field])
    answer = new Promise(() => undefined)
    await act(async () => root.render(createElement(Probe, { teamId: 'two' })))
    assert.equal(state[field], null)
    await act(() => root.unmount())
  })

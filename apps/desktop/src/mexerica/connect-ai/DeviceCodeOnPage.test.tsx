import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  localStorage: { getItem: () => 'en', setItem: () => {} },
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

const { createRoot } = await import('react-dom/client')
const { DeviceCode } = await import('../../views/settings/DeviceCode')
const { SignInOnPage } = await import('./signInOnPage')

const instance = { id: 'codex-1', provider: 'codex', label: 'Codex' } as never
const login = { attemptId: 'a', state: 'awaiting_authorization', userCode: 'K7QF-2MXD' } as never

async function text(onPage: boolean) {
  const node = dom.document.createElement('div') as unknown as HTMLElement
  const root = createRoot(node)

  await act(async () =>
    root.render(
      <SignInOnPage.Provider value={onPage}>
        <DeviceCode instance={instance} login={login} verificationUri={undefined} />
      </SignInOnPage.Provider>,
    ),
  )
  const shown = node.textContent ?? ''

  await act(async () => root.unmount())

  return shown
}

test('on a page the code asks to stay on the page; in a dialog, to keep the window open', async () => {
  assert.match(await text(true), /Stay on this page; leaving it cancels sign-in\./u)
  assert.doesNotMatch(await text(true), /window/u)
  assert.match(await text(false), /Keep this window open; leaving it cancels sign-in\./u)
})

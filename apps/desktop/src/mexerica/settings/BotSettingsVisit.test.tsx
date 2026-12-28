import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, useState } from 'react'

const dom = new Window()

mock.module('posthog-js', () => ({ default: {} }))
mock.module('../bot-settings/BotsSettings', () => ({
  BotsSettings: () => {
    const [picked, setPicked] = useState(false)

    return (
      <button type="button" onClick={() => setPicked(true)}>
        {picked ? 'one Bot' : 'the list'}
      </button>
    )
  },
}))

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')
const { BOTS_SECTION } = await import('./catalog')
const { MexericaSettingsSection } = await import('./sections')

test('picking Bot settings again returns from one Bot to the list', async () => {
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)
  const show = (visit: number) =>
    act(async () =>
      root.render(
        <MexericaSettingsSection
          section={BOTS_SECTION}
          teamId="team"
          userId="me"
          visit={visit}
          onSelect={() => {}}
          fallback={null}
          onOpenConversation={undefined}
        />,
      ),
    )

  await show(0)
  await act(async () => container.querySelector('button')?.click())
  assert.equal(container.textContent, 'one Bot')
  await show(0)
  assert.equal(container.textContent, 'one Bot', 'nothing else sends it back')
  await show(1)
  assert.equal(container.textContent, 'the list')
  await act(() => root.unmount())
})

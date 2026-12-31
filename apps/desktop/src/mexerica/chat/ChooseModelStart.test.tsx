import assert from 'node:assert/strict'

import { afterAll, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { SessionConfigState } from '../../api/session-config-types'

let data: SessionConfigState | undefined

mock.module('../../components/agent/panel/useSessionConfig', () => ({
  useSessionConfig: () => ({ data }),
}))
// Read before there is a window, so the texts stay in English.
const { ChooseModelStart } = await import('./ChooseModelStart')
const dom = new Window()
const globals = {
  window: dom,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
}
const before = Object.keys(globals).map(
  (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
)

for (const [key, value] of Object.entries(globals))
  Object.defineProperty(globalThis, key, { configurable: true, value })
afterAll(() => {
  for (const [key, descriptor] of before)
    if (descriptor) Object.defineProperty(globalThis, key, descriptor)
    else Reflect.deleteProperty(globalThis, key)
})
const { createRoot } = await import('react-dom/client')

const config = (currentValue: string, status: SessionConfigState['status'] = 'ready') =>
  ({
    status,
    options: [{ id: 'model', kind: 'model', name: 'Model', currentValue, options: [] }],
  }) as unknown as SessionConfigState

async function show(state: SessionConfigState | undefined, ownPicker = true) {
  data = state
  const opened: string[] = []
  const host = dom.document.createElement('div')

  dom.document.body.replaceChildren(host)
  const root = createRoot(host as unknown as HTMLElement)

  await act(() =>
    root.render(
      <div>
        <button data-model-chip="" onClick={() => opened.push('other chat')} />
        <div data-chat-pane="">
          <section>
            <ChooseModelStart session={{ sessionId: 'bot', teamId: 't' }} />
          </section>
          {ownPicker && <button data-model-chip="" onClick={() => opened.push('this chat')} />}
        </div>
      </div>,
    ),
  )

  return { section: host.querySelector('section')!, opened }
}

test('with no model chosen, the empty chat asks for one and opens its own picker', async () => {
  const { section, opened } = await show(config(''))

  assert.match(section.textContent, /Choose a model to start/)
  await act(() => section.querySelector('button')!.click())
  assert.deepEqual(opened, ['this chat'])
})

test('before its own picker shows, the button never opens another chat’s', async () => {
  const { section, opened } = await show(config(''), false)

  await act(() => section.querySelector('button')!.click())
  assert.deepEqual(opened, [])
})

test('a chosen model, settings still loading or an offline computer ask for nothing', async () => {
  for (const state of [config('opencode/big-pickle'), undefined, config('', 'offline')])
    assert.equal((await show(state)).section.textContent, '')
})

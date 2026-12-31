import assert from 'node:assert/strict'

import { afterAll, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

// Read before there is a window, so the texts stay in English.
const { ChooseModelButton } = await import('./ChooseModelButton')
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

async function press(ownPicker: boolean) {
  const opened: string[] = []
  const host = dom.document.createElement('div')

  dom.document.body.replaceChildren(host)
  await act(() =>
    createRoot(host as unknown as HTMLElement).render(
      <div>
        <div>
          <button data-model-chip="" onClick={() => opened.push('other chat')} />
          <textarea aria-label="Message" />
        </div>
        <div>
          <section>
            <ChooseModelButton openBot={() => opened.push('details')} />
          </section>
          {ownPicker && <button data-model-chip="" onClick={() => opened.push('this chat')} />}
          <textarea aria-label="Message" />
        </div>
      </div>,
    ),
  )
  await act(() => host.querySelector('section')!.querySelector('button')!.click())

  return opened
}

test('it opens the model list of its own chat', async () => {
  assert.deepEqual(await press(true), ['this chat'])
})

test('in a group, whose box has no model list, it opens the Agent’s details', async () => {
  assert.deepEqual(await press(false), ['details'])
})

import assert from 'node:assert/strict'

import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { ReactNode } from 'react'

const dom = new Window({ url: 'https://mexerica.local' })
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')
const { Modal } = await import('./Modal')

const host = document.createElement('div')

document.body.append(host)
const root = createRoot(host)
const render = (children: ReactNode) => act(async () => root.render(children))
const dragSuspended = () => document.documentElement.classList.contains('titlebar-drag-suspended')
const escapeFrom = (selector: string) =>
  act(async () => {
    document
      .querySelector(selector)
      ?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      )
  })

afterEach(async () => {
  await render(null)
})

test('Escape closes the modal, unless a control inside it already took the key', async () => {
  let closed = 0
  const onClose = () => {
    closed += 1
  }

  await render(
    <Modal open title="Bot" onClose={onClose}>
      <button
        data-menu=""
        onKeyDown={(event) => {
          if (event.key === 'Escape') event.preventDefault()
        }}
      />
      <input />
    </Modal>,
  )
  await escapeFrom('[data-menu]')
  assert.equal(closed, 0)
  await escapeFrom('input')
  assert.equal(closed, 1)
})

test('the titlebar stops dragging the window until the last open modal closes', async () => {
  const modals = (first: boolean, second: boolean) => (
    <>
      <Modal open={first} title="First">
        One
      </Modal>
      <Modal open={second} title="Second">
        Two
      </Modal>
    </>
  )

  await render(modals(false, false))
  assert.equal(dragSuspended(), false)
  await render(modals(true, true))
  assert.equal(dragSuspended(), true)
  await render(modals(true, false))
  assert.equal(dragSuspended(), true)
  await render(modals(false, false))
  assert.equal(dragSuspended(), false)
})

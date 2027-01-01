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
const { Button } = await import('./ui/button')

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

test('a dialog that takes the place of another gives the focus back to what opened the first', async () => {
  const frame = () => act(() => new Promise((resolve) => setTimeout(resolve, 40)))
  const view = (step: 'closed' | 'loading' | 'form') => (
    <>
      <button id="opener" />
      {step === 'loading' && (
        <Modal key="loading" open title="Loading" onClose={() => {}}>
          Loading
        </Modal>
      )}
      {step === 'form' && (
        <Modal key="form" open title="Form" onClose={() => {}}>
          <input id="field" />
        </Modal>
      )}
    </>
  )

  await render(view('closed'))
  document.querySelector<HTMLElement>('#opener')?.focus()
  await render(view('loading'))
  await frame()
  assert.notEqual(document.activeElement?.id, 'opener')
  await render(view('form'))
  await frame()
  assert.ok(document.activeElement?.closest('[role="dialog"]'))
  await render(view('closed'))
  assert.equal(document.activeElement?.id, 'opener')
})

test('Tab wraps inside the modal while its last button is disabled', async () => {
  await render(
    <Modal open title="Form" onClose={() => {}} footer={<Button disabled>Save</Button>}>
      <input id="field" />
    </Modal>,
  )
  const field = document.querySelector<HTMLElement>('#field')!
  const tab = (init: KeyboardEventInit = {}) =>
    act(async () => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true, ...init }),
      )
    })

  field.focus()
  await tab()
  assert.equal(document.activeElement?.getAttribute('aria-label'), 'Close modal')
  await tab({ shiftKey: true })
  assert.equal(document.activeElement?.id, 'field')
})

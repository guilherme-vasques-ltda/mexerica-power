import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  Event: dom.Event,
  CustomEvent: dom.CustomEvent,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
mock.module('posthog-js', () => ({ default: {} }))

let on: 'engine' | 'pi' = 'engine'
let signingIn = false

Object.assign(dom, {
  api: {
    engineMove: async () => {
      if (signingIn) {
        signingIn = false
        throw new Error('Sign in first.')
      }

      return { to: on === 'pi' ? 'engine' : 'pi', ready: true }
    },
    engineMoveStart: async ({ to }: { to: typeof on }) => {
      on = to

      return { runtimeId: to }
    },
  },
})

const { createRoot } = await import('react-dom/client')
const { PiMove } = await import('./PiMove')

test('after every move the screen offers the other way, also to an engine it was on before', async () => {
  const place = dom.document.body.appendChild(dom.document.createElement('div'))
  const root = createRoot(place as unknown as HTMLElement)
  const settle = () => act(async () => new Promise((done) => setTimeout(done, 20)))
  const show = async () => {
    await act(async () => root.render(<PiMove teamId="team" bot="bot" runtimeId={on} />))
    await settle()
  }
  const move = async () => {
    await act(async () => place.querySelector('button')!.click())
    const confirm = [...dom.document.querySelectorAll('[role="alertdialog"] button')].at(-1)!

    await act(async () => (confirm as unknown as HTMLElement).click())
    await settle()
    await show()
  }

  await show()
  assert.match(place.textContent, /Switch to Pi/u)
  await move()
  assert.match(place.textContent, /Go back to the built-in AI/u)
  await move()
  assert.match(place.textContent, /Switch to Pi/u)
  await move()
  assert.equal(on, 'pi')
  assert.match(place.textContent, /Go back to the built-in AI/u)
  await act(async () => root.unmount())
})

test('the way back shows when the first question came before this computer signed in', async () => {
  const place = dom.document.body.appendChild(dom.document.createElement('div'))
  const root = createRoot(place as unknown as HTMLElement)

  on = 'pi'
  signingIn = true
  await act(async () => root.render(<PiMove teamId="team" bot="reopened" runtimeId="pi" />))
  await act(async () => new Promise((done) => setTimeout(done, 900)))
  assert.match(place.textContent, /Go back to the built-in AI/u)
  await act(async () => root.unmount())
})

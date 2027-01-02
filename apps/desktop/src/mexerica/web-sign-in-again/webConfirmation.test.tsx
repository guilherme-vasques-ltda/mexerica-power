import assert from 'node:assert/strict'

import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, Fragment } from 'react'

import type { RuntimeInstance } from '../../types/runtime'
import type { UserInfo } from '../../types'

// Run with: cd apps/desktop && bun test src/mexerica/web-sign-in-again

const toasts: unknown[] = []
const told = (title: unknown) => void toasts.push(title)

mock.module('../../components/ui/toast', () => ({
  toast: { info: told, success: told, error: told, apiError: told },
}))

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
browser.Event = dom.Event
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const refusal = (code: string, details?: unknown) =>
  new Error(`__ATLAS_API_ERROR__${JSON.stringify({ message: code, code, details })}`)
const REFUSALS = {
  mfa: refusal('reauth_required', { method: 'mfa' }),
  sign_in: refusal('web_ai_confirmation_required'),
}
const calls: string[] = []
let confirmed = false
let kind: keyof typeof REFUSALS = 'sign_in'
const note = (name: string) => {
  calls.push(name)

  return Promise.resolve()
}

Object.assign(dom, {
  api: {
    atlasGetRuntimeInstanceStatus: () => Promise.resolve({ online: true }),
    atlasStartRuntimeLogin: (_team: string, id: string) => {
      calls.push(`start ${id}`)

      return confirmed
        ? Promise.resolve({
            attemptId: 'a',
            expiresAt: '2099-01-01T00:00:00Z',
            state: 'connected',
          })
        : Promise.reject(REFUSALS[kind])
    },
    authEmailRequestCode: (email: string) => note(`send ${email}`),
    authEmailVerifyCode: (email: string, code: string) => {
      confirmed = true

      return note(`verify ${email} ${code}`)
    },
    atlasReauthMfa: (code: string) => {
      confirmed = true

      return note(`reauth ${code}`)
    },
  },
})

const { RuntimeLoginDialog } = await import('../../views/settings/RuntimeLoginDialog')
const { StepUpPrompt } = await import('../../components/StepUpPrompt')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { createRoot } = await import('react-dom/client')

await import('../../components/MfaCodeDialog')
await import('./SignInAgainDialog')

const body = dom.document.body as unknown as HTMLElement
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 60)))
const button = (label: string) =>
  [...body.querySelectorAll('button')].find((item) => item.textContent?.trim() === label)
const REASON = 'This computer has already had an AI connected.'
let close = () => Promise.resolve()

async function press(label: string) {
  const found = button(label)

  assert.ok(found, `${label} is on the page`)
  await act(async () => found.click())
  await settle()
}

async function type(value: string) {
  const input = body.querySelector<HTMLInputElement>('input[autocomplete="one-time-code"]')

  assert.ok(input)
  Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!.call(input, value)
  await act(async () => {
    input.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
  })
  await settle()
}

async function open(asked: typeof kind) {
  kind = asked
  confirmed = false
  calls.length = 0
  toasts.length = 0
  const closed: boolean[] = []
  const instance = { id: 'rt1', provider: 'pi', label: 'Pi' } as unknown as RuntimeInstance
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  close = async () => {
    await act(() => root.unmount())
    container.remove()
  }
  await act(async () =>
    root.render(
      createElement(
        CurrentUserContext,
        { value: { id: 'u1', email: 'ana@example.com' } as UserInfo },
        createElement(
          Fragment,
          null,
          createElement(RuntimeLoginDialog, {
            teamId: 't1',
            instance,
            onClose: (connected) => closed.push(connected),
          }),
          createElement(StepUpPrompt),
        ),
      ),
    ),
  )
  await settle()

  return closed
}

afterEach(() => close())

test('without a second factor, the window says why and a code to the same email continues it', async () => {
  const closed = await open('sign_in')

  assert.ok(body.textContent?.includes(REASON))
  assert.equal(button('Try again'), undefined)
  assert.deepEqual(toasts, [])
  await press('Confirm it’s you')
  assert.deepEqual(calls, ['start rt1'], 'no code goes out before the person asks')
  await press('Send code')
  assert.equal(button('Use a different email'), undefined)
  await type('123456')
  assert.deepEqual(calls, [
    'start rt1',
    'send ana@example.com',
    'verify ana@example.com 123456',
    'start rt1',
  ])
  assert.deepEqual(closed, [true])
})

test('with a second factor, the window says why and the authenticator code continues it', async () => {
  const closed = await open('mfa')

  assert.ok(body.textContent?.includes(REASON))
  assert.equal(body.querySelector('input'), null, 'the reason comes before the code')
  await press('Confirm it’s you')
  await type('123456')
  assert.deepEqual(calls, ['start rt1', 'reauth 123456', 'start rt1'])
  assert.deepEqual(closed, [true])
})

test('closing the confirmation leaves the reason and its button, and starts nothing', async () => {
  const closed = await open('sign_in')

  await press('Confirm it’s you')
  const close = [
    ...body.querySelectorAll<HTMLButtonElement>('button[aria-label="Close modal"]'),
  ].at(-1)

  assert.ok(close)
  await act(async () => close.click())
  await settle()
  assert.ok(body.textContent?.includes(REASON))
  assert.ok(button('Confirm it’s you'))
  assert.deepEqual(calls, ['start rt1'])
  assert.deepEqual(closed, [])
})

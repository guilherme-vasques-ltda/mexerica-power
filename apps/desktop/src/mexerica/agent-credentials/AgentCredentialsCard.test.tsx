import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { CredentialInput, CredentialMeta } from '../../../shared/mexerica/agent-credentials.ts'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  document: dom.document,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
dom.localStorage.setItem('nuphos.locale', 'en')

const toasts: string[] = []

void mock.module('../../components/ui/toast', () => ({
  toast: {
    success: (title: string) => toasts.push(`ok:${title}`),
    error: (title: string) => toasts.push(`error:${title}`),
    apiError: (title: string) => toasts.push(`api:${title}`),
  },
}))

const FAKE = 'fake-credential-value-1234567890'
const meta = (extra: Partial<CredentialMeta> = {}): CredentialMeta => ({
  name: 'BILLING_API',
  origin: 'https://api.exemplo.com',
  methods: ['GET'],
  pathPrefix: '/v1',
  delivery: { kind: 'bearer' },
  active: true,
  ...extra,
})
let items: CredentialMeta[] = []
let saved: CredentialInput[] = []
let failSave = false
const calls: string[] = []

;(dom as unknown as { api: unknown }).api = {
  mexericaAgentCredentialsList: () => Promise.resolve(items),
  mexericaAgentCredentialsSave: (input: CredentialInput) => {
    if (failSave) return Promise.reject(new Error('no'))
    saved.push(input)
    const { value: _value, ...rest } = input

    items = [
      ...items.filter((item) => item.name !== input.name),
      { ...meta(), ...rest, active: true },
    ]

    return Promise.resolve(items)
  },
  mexericaAgentCredentialsSetActive: (name: string, active: boolean) => {
    calls.push(`active:${name}:${String(active)}`)
    items = items.map((item) => (item.name === name ? { ...item, active } : item))

    return Promise.resolve(items)
  },
  mexericaAgentCredentialsRemove: (name: string) => {
    calls.push(`remove:${name}`)
    items = items.filter((item) => item.name !== name)

    return Promise.resolve(items)
  },
}

const { AgentCredentialsCard } = await import('./AgentCredentialsCard')
const { createRoot } = await import('react-dom/client')
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

async function show() {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(AgentCredentialsCard)))
  await settle()
  const body = dom.document.body
  const button = (name: string) =>
    [...body.querySelectorAll('button')].find(
      (node) => node.textContent?.trim() === name || node.getAttribute('aria-label') === name,
    ) as HTMLElement | undefined
  const type = async (input: Element, text: string) => {
    const setter = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set

    setter?.call(input, text)
    await act(() => {
      input.dispatchEvent(new dom.Event('input', { bubbles: true }))
    })
  }

  return { body, button, root, type }
}

beforeEach(() => {
  dom.document.body.innerHTML = ''
  toasts.length = 0
  calls.length = 0
  saved = []
  failSave = false
  items = [meta()]
})

test('lists name, address, scope and state, never a key', async () => {
  const { body, root } = await show()
  const text = body.textContent ?? ''

  for (const shown of ['BILLING_API', 'https://api.exemplo.com/v1', 'GET', 'Active'])
    assert.ok(text.includes(shown), shown)
  assert.equal(text.includes(FAKE), false)
  await act(() => root.unmount())
})

test('revokes and activates without asking for the key again', async () => {
  const { button, root } = await show()

  await act(async () => button('BILLING_API: Active')?.click())
  await settle()
  assert.deepEqual(calls, ['active:BILLING_API:false'])
  await act(() => root.unmount())
})

test('adds a credential with a password field, and the key is gone after saving', async () => {
  items = []
  const { body, button, root, type } = await show()

  await act(async () => button('Add credential')?.click())
  await settle()
  const inputs = [...body.querySelectorAll('input')]
  const secret = inputs.find((node) => node.getAttribute('type') === 'password')

  assert.ok(secret)
  await type(inputs[0] as Element, 'BILLING_API')
  await type(secret, FAKE)
  await type(inputs[2] as Element, 'https://api.exemplo.com')
  await type(inputs[3] as Element, '/v1')
  await act(async () => button('Save')?.click())
  await settle()
  assert.equal(saved[0]?.value, FAKE)
  assert.deepEqual(toasts, ['ok:Credential saved'])
  assert.equal(body.textContent?.includes(FAKE), false)
  assert.equal(
    [...body.querySelectorAll('input')].some((node) => node.value.includes(FAKE)),
    false,
  )
  assert.ok(body.textContent?.includes('BILLING_API'))
  await act(() => root.unmount())
})

test('replacing a key starts with an empty field and keeps the saved one when left empty', async () => {
  const { body, button, root } = await show()

  await act(async () => button('Replace key')?.click())
  await settle()
  const secret = [...body.querySelectorAll('input')].find(
    (node) => node.getAttribute('type') === 'password',
  )

  assert.equal(secret?.value, '')
  await act(async () => button('Save')?.click())
  await settle()
  assert.equal(saved[0]?.value, undefined)
  await act(() => root.unmount())
})

test('removing asks first', async () => {
  const { body, button, root } = await show()

  await act(async () => button('Remove')?.click())
  await settle()
  assert.deepEqual(calls, [])
  assert.ok(body.textContent?.includes('Remove BILLING_API?'))
  const confirm = [...body.querySelectorAll('button')].filter(
    (node) => node.textContent?.trim() === 'Remove',
  )

  await act(async () => (confirm.at(-1) as HTMLElement).click())
  await settle()
  assert.deepEqual(calls, ['remove:BILLING_API'])
  await act(() => root.unmount())
})

test('a failed save is a toast, and the dialog stays open', async () => {
  failSave = true
  const { body, button, root } = await show()

  await act(async () => button('Replace key')?.click())
  await settle()
  await act(async () => button('Save')?.click())
  await settle()
  assert.deepEqual(toasts, ['api:Could not save the credential'])
  assert.ok(body.textContent?.includes('The key is saved on this computer'))
  await act(() => root.unmount())
})

import assert from 'node:assert/strict'

import { notifyManager, QueryClient } from '@tanstack/react-query'
import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { WikiSuggestion } from './contract'
import type { ReactNode } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  document: dom.document,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

notifyManager.setScheduler(queueMicrotask)
const client = new QueryClient()
const received: unknown[] = []

mock.module('../../lib/query/client', () => ({ queryClient: client }))
mock.module('../../components/Modal', () => ({
  Modal: ({ children, footer }: { children: ReactNode; footer: ReactNode }) => (
    <>
      {children}
      {footer}
    </>
  ),
}))
mock.module('./client', () => ({
  suggestWiki: async (team: string, id: string, draft: unknown) => {
    received.push({ team, id, draft })
  },
  decideWikiSuggestion: async (team: string, id: string, change: unknown) => {
    received.push({ team, id, change })
  },
}))

const { createRoot } = await import('react-dom/client')
const { WikiSuggestionForm } = await import('./WikiSuggestionForm')
const { claimUnsavedText } = await import('../unsaved-text/kept')

const original: WikiSuggestion = {
  id: 'one',
  title: 'Delivery calendar',
  text: 'Check holidays',
  mine: false,
  canReview: true,
  expiresAt: '2027-01-29T17:00:00Z',
}

test('a suggestion starts empty and needs an explicit send, and review sends only edited text', async () => {
  const body = dom.document.body
  let root = createRoot(body as unknown as HTMLElement)
  const reopen = async () => {
    await act(() => root.unmount())
    root = createRoot(body as unknown as HTMLElement)
    await render()
  }
  const render = (existing?: WikiSuggestion) =>
    act(async () => {
      root.render(
        <WikiSuggestionForm
          key={existing?.id ?? 'new'}
          teamId="team"
          existing={existing}
          onBack={() => {}}
          onSaved={() => {}}
        />,
      )
    })
  const input = (selector: 'input' | 'textarea', value: string) =>
    act(async () => {
      const field = body.querySelector(selector)!
      const prototype =
        selector === 'input' ? dom.HTMLInputElement.prototype : dom.HTMLTextAreaElement.prototype

      Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(field, value)
      field.dispatchEvent(new dom.Event('input', { bubbles: true }))
    })
  const button = (name: string) => {
    const btn = [...body.querySelectorAll('button')].find((item) => item.textContent === name)

    assert.ok(btn, name)

    return btn
  }
  const submit = () =>
    act(async () => {
      body
        .querySelector('form')!
        .dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true }))
    })

  try {
    await render()
    assert.equal(body.querySelector('input')!.value, '')
    assert.equal(body.querySelector('textarea')!.value, '')
    assert.equal(button('Preview').disabled, true)
    await input('input', original.title)
    claimUnsavedText('ana')
    await input('textarea', original.text)
    // The app closes: what was typed is there when the form opens again.
    await reopen()
    assert.equal(body.querySelector('input')!.value, original.title)
    await submit()
    assert.ok(body.textContent.includes(original.text))
    assert.equal(button('Send for review').disabled, false)
    assert.equal(received.length, 0)
    await submit()
    assert.deepEqual(received[0], {
      team: 'team',
      id: (received[0] as { id: string }).id,
      draft: { title: original.title, text: original.text },
    })
    await reopen()
    assert.equal(body.querySelector('textarea')!.value, '')

    await render(original)
    await input('textarea', 'Check the local holiday calendar before promising delivery')
    await submit()
    assert.equal(button('Publish to Wiki').disabled, false)
    assert.equal(received.length, 1)
    await submit()
    assert.deepEqual(received[1], {
      team: 'team',
      id: 'one',
      change: {
        action: 'publish',
        title: original.title,
        text: 'Check the local holiday calendar before promising delivery',
      },
    })
  } finally {
    await act(() => root.unmount())
    client.clear()
  }
})

import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

const dom = new Window()

for (const [key, value] of Object.entries({
  localStorage: { getItem: () => 'en', setItem: mock() },
  window: dom,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  HTMLInputElement: dom.HTMLInputElement,
  Element: dom.Element,
  Node: dom.Node,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

const errors: string[] = []

mock.module('../../components/ui/toast', () => ({
  toast: { apiError: (title: string, cause: unknown) => errors.push(title, String(cause)) },
}))

const { createRoot } = await import('react-dom/client')
const { ApiKeyEntry } = await import('../../views/settings/ApiKeyEntry')

const MARKER = 'sk-ant-SYNTHETIC-MARKER-123'

async function render(provider: 'codex' | 'claude-code') {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const sent: string[] = []

  await act(async () => {
    root.render(<ApiKeyEntry provider={provider} onSubmit={async (key) => void sent.push(key)} />)
  })
  const input = () => container.querySelector('input') as unknown as HTMLInputElement
  const type = async (value: string) => {
    const setter = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set

    await act(async () => {
      setter?.call(input(), value)
      input().dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
    })
  }
  const submit = () =>
    act(async () => {
      container.querySelector('form')?.requestSubmit()
      await Promise.resolve()
    })

  return {
    container,
    sent,
    type,
    submit,
    button: () => container.querySelector('button[type="submit"]') as HTMLButtonElement | null,
    alert: () => container.querySelector('[role="alert"]')?.textContent ?? '',
    unmount: () => act(() => root.unmount()),
  }
}

test('an Anthropic key in the OpenAI sign-in is named and never sent', async () => {
  const view = await render('codex')

  try {
    await view.type(`${MARKER}\n`)
    assert.equal(
      view.alert(),
      'This key looks like it is from Anthropic, and this field is for OpenAI. Paste the right key or switch provider.',
    )
    assert.equal(view.button()?.disabled, true)
    await view.submit()
    assert.deepEqual(view.sent, [])
    assert.deepEqual(errors, [])
    assert.doesNotMatch(view.container.textContent ?? '', /SYNTHETIC-MARKER/u)

    await view.type('sk-proj-SYNTHETICfixture0123456789abcdef')
    assert.equal(view.alert(), '')
    assert.equal(view.button()?.disabled, false)
    await view.submit()
    assert.deepEqual(view.sent, ['sk-proj-SYNTHETICfixture0123456789abcdef'])
  } finally {
    await view.unmount()
  }
})

test('an OpenAI key in the Anthropic sign-in is blocked; an old sk- key is not', async () => {
  const view = await render('claude-code')

  try {
    await view.type('sk-svcacct-SYNTHETICfixture0123456789')
    assert.match(view.alert(), /from OpenAI, and this field is for Anthropic/u)
    assert.equal(view.button()?.disabled, true)

    await view.type('sk-SYNTHETICfixture0123456789abcdefgh')
    assert.equal(view.alert(), '')
    assert.equal(view.button()?.disabled, false)
  } finally {
    await view.unmount()
  }
})

import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { ReactNode } from 'react'

mock.module('../../components/Modal', () => ({
  Modal: (props: {
    open: boolean
    title: string
    description?: string
    children: ReactNode
    footer?: ReactNode
  }) => {
    if (!props.open) return null
    const warning = props.description
      ? createElement('p', { 'data-warning': true }, props.description)
      : null

    return createElement(
      'div',
      { 'data-modal': true },
      createElement('h2', null, props.title),
      warning,
      props.children,
      props.footer,
    )
  },
}))

const { SigningSecretDialog } = await import('./SigningSecretDialog')

test('renders one-time secret, warning, and copies secret to clipboard', async () => {
  const dom = new Window()
  let copiedValue = ''

  for (const [key, value] of Object.entries({
    window: dom,
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
    navigator: {
      userAgent: 'happy-dom',
      clipboard: {
        writeText: async (text: string) => {
          copiedValue = text
        },
      },
    },
  })) {
    Object.defineProperty(globalThis, key, { configurable: true, value })
  }

  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  let closed = false

  await act(() =>
    root.render(
      createElement(SigningSecretDialog, {
        secret: 'whsec_0123456789abcdef0123456789abcdef0123456789abcdef',
        onClose: () => {
          closed = true
        },
      }),
    ),
  )

  assert.ok(
    container.textContent?.includes('whsec_0123456789abcdef0123456789abcdef0123456789abcdef'),
  )
  assert.ok(
    container.querySelector('[data-warning]')?.textContent?.includes('will not show it again'),
  )

  const buttons = [...container.querySelectorAll('button')] as unknown as HTMLElement[]
  const copyButton = buttons.find((b) => b.textContent?.includes('Copy'))
  const doneButton = buttons.find((b) => b.textContent?.includes('Done'))

  assert.ok(copyButton)
  assert.ok(doneButton)
  await act(async () => {
    copyButton.click()
    await Promise.resolve()
  })
  assert.equal(copiedValue, 'whsec_0123456789abcdef0123456789abcdef0123456789abcdef')
  await act(async () => {
    doneButton.click()
    await Promise.resolve()
  })
  assert.equal(closed, true)

  await act(() => root.unmount())
})

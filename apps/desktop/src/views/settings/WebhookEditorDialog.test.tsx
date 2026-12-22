import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { ReactNode } from 'react'
import type { WebhookInput } from '../../types/webhooks'

// Run with: cd apps/desktop && bun test src/views/settings/WebhookEditorDialog.test.tsx

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  Event: dom.Event,
  navigator: dom.navigator,
  MutationObserver: dom.MutationObserver,
  ResizeObserver: dom.ResizeObserver,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

const errors = mock((title: string, body?: string) => ({ title, body }))

mock.module('../../components/ui/toast', () => ({
  toast: { error: errors, success: mock(), apiError: mock() },
}))
mock.module('../../components/Modal', () => ({
  Modal: (props: { title: string; children: ReactNode; footer: ReactNode }) =>
    createElement(
      'div',
      { role: 'dialog', 'aria-label': props.title },
      props.children,
      props.footer,
    ),
}))
mock.module('../../components/ui/button', () => ({
  Button: (props: {
    children: ReactNode
    onClick?: () => void
    disabled?: boolean
    type?: string
  }) =>
    createElement(
      'button',
      { type: props.type ?? 'button', disabled: props.disabled, onClick: props.onClick },
      props.children,
    ),
}))
mock.module('../../components/ui/checkbox', () => ({
  Checkbox: (props: { checked: boolean; onCheckedChange: (on: boolean) => void }) =>
    createElement('input', {
      type: 'checkbox',
      checked: props.checked,
      onChange: (event: { target: { checked: boolean } }) =>
        props.onCheckedChange(event.target.checked),
    }),
}))
mock.module('../../components/ui/icon-button', () => ({
  IconButton: (props: { label: string; onClick: () => void }) =>
    createElement('button', {
      type: 'button',
      'aria-label': props.label,
      onClick: props.onClick,
    }),
}))

const { WebhookEditorDialog } = await import('./WebhookEditorDialog')

async function open(
  target: Parameters<typeof WebhookEditorDialog>[0]['target'] = 'new',
  events: string[] = ['session.turn.completed', 'task.reported'],
) {
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const submitted: WebhookInput[] = []
  let closed = 0

  await act(() =>
    root.render(
      createElement(WebhookEditorDialog, {
        target,
        events: events as Parameters<typeof WebhookEditorDialog>[0]['events'],
        onClose: () => {
          closed++
        },
        onSubmit: async (input) => {
          submitted.push(input)
        },
      }),
    ),
  )

  const field = (placeholder: string) => {
    const found = container.querySelector(`input[placeholder="${placeholder}"]`)

    assert.ok(found, `the ${placeholder} field`)

    return found as unknown as HTMLInputElement
  }
  const url = () => {
    const found = container.querySelectorAll('input')[1]

    assert.ok(found, 'the URL field')

    return found as unknown as HTMLInputElement
  }
  const button = (name: string) => {
    const found = [...container.querySelectorAll('button')].find(
      (item) => item.textContent?.trim() === name,
    )

    assert.ok(found, `the ${name} button`)

    return found as unknown as HTMLButtonElement
  }
  const type = async (input: HTMLInputElement, value: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!.call(
        input,
        value,
      )
      input.dispatchEvent(new dom.Event('input', { bubbles: true }))
    })
  }

  return {
    container,
    submitted,
    field,
    url,
    button,
    type,
    closed: () => closed,
    unmount: () => act(() => root.unmount()),
  }
}

test('saving without a name, an https:// URL and an event says what is missing', async () => {
  const form = await open()
  const save = form.button('Save')

  errors.mockClear()
  await act(async () => save.click())
  assert.equal(form.submitted.length, 0)
  assert.equal(errors.mock.calls.at(-1)?.[0], 'Missing details')

  await form.type(form.field('e.g. Ops alerts'), 'Ops alerts')
  await form.type(form.url(), 'http://example.com/hook')
  const boxes = [...form.container.querySelectorAll('input[type="checkbox"]')] as HTMLInputElement[]

  await act(async () => boxes[1]!.click())
  errors.mockClear()
  await act(async () => save.click())
  assert.equal(form.submitted.length, 0)
  assert.equal(errors.mock.calls.at(-1)?.[0], 'Missing details')
  await form.unmount()
})

test('a valid webhook is submitted with its events and headers, then closes', async () => {
  const form = await open()

  await form.type(form.field('e.g. Ops alerts'), '  Ops alerts  ')
  await form.type(form.url(), 'https://example.com/hook')
  await act(async () => form.button('+ Add header').click())
  await form.type(form.field('Authorization'), 'Authorization')
  await form.type(form.field('Bearer …'), 'Bearer token')
  await act(async () => form.button('Save').click())

  assert.deepEqual(form.submitted, [
    {
      name: 'Ops alerts',
      url: 'https://example.com/hook',
      scope: 'session',
      events: ['session.turn.completed'],
      headers: [{ name: 'Authorization', value: 'Bearer token' }],
    },
  ])
  assert.equal(form.closed(), 1)
  await form.unmount()
})

test('an event this build does not know opens the dialog and is not chosen by itself', async () => {
  const form = await open('new', ['session.turn.completed', 'session.not_yet_known'])
  const text = form.container.textContent ?? ''
  const boxes = [...form.container.querySelectorAll('input[type="checkbox"]')] as HTMLInputElement[]

  assert.match(text, /Reply finished/u)
  assert.match(text, /New event/u)
  assert.match(text, /session\.not_yet_known/u)
  assert.deepEqual(
    boxes.map((box) => box.checked),
    [true, false],
  )
  await form.unmount()
})

test('editing keeps an unknown event that was already chosen', async () => {
  const hook = {
    id: 'hook-1',
    name: 'Ops alerts',
    url: 'https://example.com/hook',
    scope: 'session',
    events: ['session.not_yet_known'],
    headers: [],
  } as unknown as Parameters<typeof WebhookEditorDialog>[0]['target']
  const form = await open(hook, ['session.turn.completed', 'session.not_yet_known'])

  await act(async () => form.button('Save').click())
  assert.deepEqual(form.submitted[0]?.events, ['session.not_yet_known'])
  await form.unmount()
})

test('the new webhook form shows no Nuphos or internal tool names', async () => {
  const form = await open()
  const text = `${form.container.textContent ?? ''} ${[...form.container.querySelectorAll('input')]
    .map((input) => input.getAttribute('placeholder') ?? '')
    .join(' ')}`

  assert.doesNotMatch(text, /nuphos|webhook_id/iu)
  await form.unmount()
})

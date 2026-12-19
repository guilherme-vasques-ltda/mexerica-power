import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createRef, useImperativeHandle, useState } from 'react'

import type { CheckInput } from './checks'

const dom = new Window()
const requests: CheckInput[] = []

Object.assign(dom, {
  api: {
    mexericaModelCheck: (input: CheckInput) => {
      requests.push(input)

      return Promise.resolve({ status: 'ok' })
    },
  },
})
for (const [key, value] of Object.entries({
  localStorage: { getItem: () => 'en', setItem: mock() },
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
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

mock.module('./bots', () => ({ useBotsOn: () => [] }))
const checksBlocked: boolean[] = []

mock.module('./ConnectionChecks', () => ({
  ConnectionChecks: ({ blocked }: { blocked?: boolean }) => {
    checksBlocked.push(Boolean(blocked))

    return null
  },
}))

const { createRoot } = await import('react-dom/client')
const { KeyForm } = await import('./KeyForm')
const { useConnectionChecks } = await import('./verifyKey')
const { CONNECT_AI_PROVIDERS } = await import('./catalog')

const MARKER = 'sk-ant-SYNTHETIC-MARKER-123'
const provider = (id: string) => {
  const found = CONNECT_AI_PROVIDERS.find((item) => item.id === id)

  assert.ok(found)

  return found
}

function Form({ id, initial, onSave }: { id: string; initial: string; onSave: () => void }) {
  const [apiKey, setKey] = useState(initial)
  const entry = provider(id)

  return (
    <KeyForm
      cards={{ selected: entry.id, url: '', model: '' }}
      saving={false}
      change={() => {}}
      setKey={setKey}
      apiKey={apiKey}
      entry={entry}
      checks={{} as never}
      name=""
      model=""
      canSave
      onCancel={() => {}}
      onSave={onSave}
    />
  )
}

async function render(id: string, initial: string) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const saved: string[] = []

  await act(async () => {
    root.render(<Form id={id} initial={initial} onSave={() => saved.push(id)} />)
  })
  const connect = () =>
    [...container.querySelectorAll('button')].find((button) => button.textContent === 'Connect')
  const type = async (value: string) => {
    const input = container.querySelector('input[type="password"]') as unknown as HTMLInputElement
    const setter = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set

    await act(async () => {
      setter?.call(input, value)
      input.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
    })
  }

  return {
    container,
    saved,
    connect,
    type,
    alert: () => container.querySelector('[role="alert"]')?.textContent ?? '',
    unmount: () => act(() => root.unmount()),
  }
}

test('a key from another company is named, and Connect waits for the right one', async () => {
  const view = await render('openai', ` ${MARKER}\n`)

  try {
    assert.equal(
      view.alert(),
      'This key looks like it is from Anthropic, and this field is for OpenAI. Paste the right key or switch provider.',
    )
    assert.equal(view.connect()?.disabled, true)
    const field = view.container.querySelector('input[type="password"]')

    assert.equal(field?.getAttribute('aria-invalid'), 'true')
    assert.equal(checksBlocked.at(-1), true)
    view.connect()?.click()
    assert.deepEqual(view.saved, [])
    assert.doesNotMatch(view.container.textContent ?? '', /SYNTHETIC-MARKER/u)

    await view.type('sk-proj-SYNTHETICfixture0123456789')
    assert.equal(view.alert(), '')
    assert.equal(view.connect()?.disabled, false)
    assert.equal(
      view.container.querySelector('input[type="password"]')?.getAttribute('aria-invalid'),
      null,
    )
    assert.equal(checksBlocked.at(-1), false)
    view.connect()?.click()
    assert.deepEqual(view.saved, ['openai'])
  } finally {
    await view.unmount()
  }
})

test('a gateway or an unknown key format is never blocked', async () => {
  for (const [id, key] of [
    ['openrouter', MARKER],
    ['deepseek', 'sk-SYNTHETICfixture0123456789'],
  ]) {
    const view = await render(id, key)

    try {
      assert.equal(view.alert(), '')
      assert.equal(view.connect()?.disabled, false)
    } finally {
      await view.unmount()
    }
  }
})

test('the key check never sends a key from another company', async () => {
  const ref = createRef<ReturnType<typeof useConnectionChecks>>()

  function Checks({ apiKey }: { apiKey: string }) {
    const checks = useConnectionChecks(provider('google'), '', apiKey, '', true)

    useImperativeHandle(ref, () => checks)

    return null
  }
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)

  try {
    await act(async () => root.render(<Checks apiKey={MARKER} />))
    await act(async () => ref.current?.check('key'))
    assert.deepEqual(requests, [])
    assert.equal(ref.current?.results.key, 'key')
    assert.doesNotMatch(JSON.stringify(ref.current?.results), /SYNTHETIC-MARKER/u)

    await act(async () => root.render(<Checks apiKey="AIzaSYNTHETICfixture0123456789" />))
    await act(async () => ref.current?.check('key'))
    assert.equal(requests.length, 1)
  } finally {
    await act(() => root.unmount())
  }
})

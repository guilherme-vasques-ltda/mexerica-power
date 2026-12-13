import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createRef, useImperativeHandle } from 'react'

import type { CheckInput, CheckResult } from './checks'

const dom = new Window()
const requests: CheckInput[] = []
let respond: (input: CheckInput) => Promise<CheckResult>

Object.assign(dom, {
  api: {
    mexericaModelCheck: (input: CheckInput) => {
      requests.push(input)

      return respond(input)
    },
  },
})
for (const [key, value] of Object.entries({
  localStorage: { getItem: () => 'en', setItem: () => {} },
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  window: dom,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

const { createRoot } = await import('react-dom/client')
const { ConnectionChecks } = await import('./ConnectionChecks')
const { useConnectionChecks } = await import('./verifyKey')
const { CONNECT_AI_PROVIDERS } = await import('./catalog')
const entry = CONNECT_AI_PROVIDERS[0]
const ref = createRef<ReturnType<typeof useConnectionChecks>>()

function read() {
  assert.ok(ref.current)

  return ref.current
}

function Card({ apiKey, model }: { apiKey: string; model: string }) {
  const checks = useConnectionChecks(entry, '', apiKey, model, true)

  useImperativeHandle(ref, () => checks)

  return (
    <ConnectionChecks
      checks={checks}
      name={entry.name}
      model={model}
      other={false}
      choose={() => {}}
      saving={false}
    />
  )
}

function fixture() {
  requests.length = 0
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)
  const render = (apiKey = 'fixture-value', model = '') =>
    act(() => root.render(<Card apiKey={apiKey} model={model} />))
  const click = async (label: string) => {
    const button = [...container.querySelectorAll('button')].find(
      (item) => item.textContent === label,
    )

    assert.ok(button)
    assert.equal(button.disabled, false)
    await act(async () => {
      button.click()
    })
  }

  return { render, click, container, close: () => act(() => root.unmount()) }
}

test('nothing runs on paste; key, provider IDs and optional tool proof stay separate', async () => {
  const ui = fixture()

  try {
    await ui.render()
    assert.equal(requests.length, 0)
    respond = async ({ action }) =>
      action === 'list' ? { status: 'ok', models: ['listed-a', 'listed-b'] } : { status: 'ok' }
    await ui.click('Fetch models')
    assert.equal(read().value, undefined)
    assert.equal(read().selected, 'listed-a')
    await ui.click('Test key')
    assert.deepEqual(read().value?.models, ['listed-a', 'listed-b'])
    assert.deepEqual(
      requests.map((r) => r.action),
      ['list', 'key'],
    )
    await ui.render('fixture-value', 'listed-b')
    await ui.click('Test tools')
    assert.deepEqual(requests.at(-1), {
      action: 'tools',
      model: 'listed-b',
      protocol: entry.protocol,
      apiKey: 'fixture-value',
      baseUrl: entry.baseUrl,
    })
    assert.equal(read().value?.models[0], 'listed-b')
    assert.match(ui.container.textContent, /No tool was run/)
    assert.doesNotMatch(ui.container.textContent, /fixture-value/)
    respond = async () => ({ status: 'key' })
    await ui.click('Test tools')
    assert.equal(read().value, undefined)
    assert.match(ui.container.textContent, /did not accept this key/)
  } finally {
    await ui.close()
  }
})

test('an anonymous catalog, a cancelled test and a late key result cannot enable save', async () => {
  const ui = fixture()

  try {
    await ui.render()
    respond = async () => ({ status: 'ok', models: ['one'] })
    await ui.click('Fetch models')
    respond = async () => ({ status: 'unverified' })
    await ui.click('Test key')
    assert.match(ui.container.textContent, /could not be verified/)
    respond = async () => ({ status: 'cancelled' })
    await ui.click('Test tools')
    assert.equal(read().value, undefined)
    assert.equal(read().results.tools, undefined)
    let finish!: (value: CheckResult) => void

    respond = () =>
      new Promise((resolve) => {
        finish = resolve
      })
    await ui.click('Test key')
    await ui.render('second-fixture')
    assert.equal(read().busy, true)
    await ui.render()
    await act(async () => {
      finish({ status: 'ok' })
    })
    assert.equal(read().busy, false)
    assert.deepEqual(read().results, {})
    assert.equal(read().value, undefined)
  } finally {
    await ui.close()
  }
})

test('an empty provider list cannot silently turn into preset models', async () => {
  const ui = fixture()

  try {
    await ui.render()
    respond = async () => ({ status: 'ok', models: [] })
    await ui.click('Test key')
    await ui.click('Fetch models')
    assert.equal(read().selected, '')
    assert.equal(read().value, undefined)
    assert.match(ui.container.textContent, /returned no models/)
    await ui.render('fixture-value', 'manual')
    assert.deepEqual(read().value?.models, ['manual'])
  } finally {
    await ui.close()
  }
})

test('replacing a key preserves the existing model or waits for a new selection', async () => {
  const ui = fixture()

  try {
    await ui.render('new-fixture', 'second')
    respond = async () => ({ status: 'ok', models: ['first', 'second'] })
    await ui.click('Fetch models')
    await ui.click('Test key')
    assert.equal(read().value?.models[0], 'second')
    respond = async () => ({ status: 'ok', models: ['first'] })
    await ui.click('Fetch models')
    assert.equal(read().selected, '')
    assert.equal(read().value, undefined)
    await ui.render('new-fixture', 'first')
    assert.equal(read().value?.models[0], 'first')
  } finally {
    await ui.close()
  }
})

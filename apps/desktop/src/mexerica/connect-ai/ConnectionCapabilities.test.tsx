import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createRef, useImperativeHandle, useState } from 'react'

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
  localStorage: { getItem: () => 'en', setItem: mock() },
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  window: dom,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  NodeFilter: dom.NodeFilter,
  MutationObserver: dom.MutationObserver,
  ResizeObserver: dom.ResizeObserver,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

const { createRoot } = await import('react-dom/client')
const { ConnectionChecks } = await import('./ConnectionChecks')
const { useConnectionChecks } = await import('./verifyKey')
const { CONNECT_AI_PROVIDERS } = await import('./catalog')
const openai = CONNECT_AI_PROVIDERS.find((row) => row.id === 'openai')
const ref = createRef<ReturnType<typeof useConnectionChecks>>()

if (!openai) throw new Error('The OpenAI card is missing.')

function Card({ initialModel }: { initialModel: string }) {
  const [model, choose] = useState(initialModel)
  const checks = useConnectionChecks(openai, openai.baseUrl, 'fixture-value', model, true)

  useImperativeHandle(ref, () => checks)

  return (
    <ConnectionChecks
      checks={checks}
      name="OpenAI"
      model={model}
      other={false}
      choose={choose}
      saving={false}
    />
  )
}

async function fixture(model = '') {
  requests.length = 0
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(<Card initialModel={model} />))
  const button = (label: string) => {
    const found = [...container.querySelectorAll('button')].find((b) => b.textContent === label)

    assert.ok(found)

    return found
  }
  const click = async (label: string) => {
    await act(async () => {
      button(label).click()
    })
  }
  const row = (label: string) => {
    const item = [...container.querySelectorAll('li')].find((li) =>
      li.textContent?.startsWith(label),
    )

    assert.ok(item)

    return item.textContent ?? ''
  }
  const close = async () => {
    await act(() => root.unmount())
    container.remove()
  }

  return { container, button, click, row, close }
}

test('before any check, nothing is claimed: connected, model and tools are not verified', async () => {
  const ui = await fixture()

  try {
    assert.match(ui.row('Connected'), /Not verified/)
    assert.match(ui.row('Model available'), /Not verified/)
    assert.match(ui.row('Tools'), /Not verified.*may charge/)
    assert.equal(requests.length, 0)
  } finally {
    await ui.close()
  }
})

test('a restricted key is accepted with limits and lets the person type a model', async () => {
  const ui = await fixture()

  try {
    respond = async () => ({ status: 'restricted' })
    await ui.click('Fetch models')
    assert.match(ui.container.textContent ?? '', /cannot list models/)
    assert.ok(ui.container.querySelector('input'))
    await ui.click('Test key')
    assert.equal(
      [...ui.container.querySelectorAll('p')].filter((p) =>
        p.textContent?.includes('permissions do not allow this check'),
      ).length,
      1,
    )
    assert.match(ui.row('Connected'), /Limited.*limited permissions/)
    assert.doesNotMatch(ui.container.textContent ?? '', /did not accept this key/)
  } finally {
    await ui.close()
  }
})

test('text and listing never turn into tools; a Responses-only model cannot be tool tested', async () => {
  const ui = await fixture()

  try {
    respond = async ({ action }) =>
      action === 'list' ? { status: 'ok', models: ['gpt-6.2-sol', 'gpt-5-mini'] } : { status: 'ok' }
    await ui.click('Fetch models')
    await ui.click('Test key')
    assert.equal(ref.current?.selected, 'gpt-6.2-sol')
    assert.deepEqual(ref.current?.listed, ['gpt-6.2-sol'])
    assert.match(ui.row('Connected'), /Confirmed/)
    assert.match(ui.row('Model available'), /Confirmed/)
    assert.match(ui.row('Tools'), /Not available.*cannot use tools/)
    assert.equal(ui.button('Test tools').disabled, true)
    assert.deepEqual(ref.current?.value?.models, ['gpt-6.2-sol'])
    assert.deepEqual(
      requests.map((r) => r.action),
      ['list', 'key'],
    )
  } finally {
    await ui.close()
  }
})

test('a retired model is never offered, saved or sent a test', async () => {
  const ui = await fixture('gpt-5-mini')

  try {
    respond = async ({ action }) =>
      action === 'list' ? { status: 'ok', models: ['gpt-5-mini'] } : { status: 'ok' }
    await ui.click('Fetch models')
    await ui.click('Test key')
    assert.equal(ref.current?.value, undefined)
    assert.equal(ui.button('Test tools').disabled, true)
    assert.equal(requests.filter((r) => r.action === 'tools').length, 0)
  } finally {
    await ui.close()
  }
})

test('an inconclusive tool test keeps the key and model confirmed without retrying', async () => {
  const ui = await fixture()

  try {
    respond = async ({ action }) => {
      if (action === 'list') return { status: 'ok', models: ['gpt-6-nova'] }

      return { status: action === 'tools' ? 'unsupported' : 'ok' }
    }
    await ui.click('Fetch models')
    await ui.click('Test key')
    await ui.click('Test tools')
    assert.match(ui.row('Connected'), /Confirmed/)
    assert.match(ui.row('Model available'), /Confirmed/)
    assert.match(ui.row('Tools'), /Not verified.*could not confirm whether the model can use tools/)
    assert.equal(ui.container.querySelector('[role="alert"]'), null)
    assert.ok(
      [...ui.container.querySelectorAll('[role="status"]')].some(
        (line) => line.textContent === 'Test inconclusive',
      ),
    )
    assert.equal(requests.filter((r) => r.action === 'tools').length, 1)

    respond = async () => ({ status: 'cancelled' })
    await ui.click('Test tools')
    assert.match(ui.row('Tools'), /Not verified.*could not confirm/)
    respond = async () => ({ status: 'ok' })
    await ui.click('Test tools')
    assert.match(ui.row('Tools'), /Confirmed/)
    assert.doesNotMatch(ui.container.textContent ?? '', /Test inconclusive/)
  } finally {
    await ui.close()
  }
})

test('only a passed tool test confirms tools, for the model it ran on', async () => {
  const ui = await fixture()

  try {
    respond = async ({ action }) =>
      action === 'list' ? { status: 'ok', models: ['gpt-6-nova'] } : { status: 'ok' }
    await ui.click('Fetch models')
    await ui.click('Test key')
    await ui.click('Test tools')
    assert.match(ui.row('Tools'), /Confirmed.*requested the test tool/)
    assert.equal(requests.at(-1)?.action, 'tools')
  } finally {
    await ui.close()
  }
})

test('a key pasted into the model field is never repeated, and nothing can be tested or saved', async () => {
  const ui = await fixture('gpt-fixture-value')

  try {
    respond = async () => ({ status: 'restricted' })
    await ui.click('Fetch models')
    await ui.click('Test key')
    const summary = ui.container.querySelector('section')

    assert.ok(summary)
    assert.doesNotMatch(summary.textContent ?? '', /fixture-value/)
    assert.match(ui.row('Model available'), /No model chosen yet/)
    assert.equal(ui.button('Test tools').disabled, true)
    assert.equal(ref.current?.value, undefined)
    assert.equal(requests.filter((r) => r.action === 'tools').length, 0)
  } finally {
    await ui.close()
  }
})

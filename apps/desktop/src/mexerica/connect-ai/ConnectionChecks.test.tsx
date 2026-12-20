import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createRef, useImperativeHandle, useState } from 'react'

import type { ConnectAiProvider } from './catalog'
import type { CheckInput, CheckResult } from './checks'
import type { AppSelectOption } from '../../components/ui/select'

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

mock.module('../../components/ui/select', () => ({
  AppSelect: (props: {
    ariaLabel: string
    disabled?: boolean
    value: string
    options: AppSelectOption[]
    onValueChange: (value: string) => void
  }) => (
    <select
      aria-label={props.ariaLabel}
      disabled={props.disabled}
      value={props.value}
      onChange={(event) => props.onValueChange(event.currentTarget.value)}
    >
      <option value="" />
      {props.options.map(({ value, label }) => (
        <option key={value} value={value}>
          {label}
        </option>
      ))}
    </select>
  ),
}))

const { createRoot } = await import('react-dom/client')
const { ConnectionChecks } = await import('./ConnectionChecks')
const { useConnectionChecks } = await import('./verifyKey')
const { CONNECT_AI_PROVIDERS } = await import('./catalog')
const entry = CONNECT_AI_PROVIDERS[0]
const ref = createRef<ReturnType<typeof useConnectionChecks>>()
let blocked = false

function read() {
  assert.ok(ref.current)

  return ref.current
}

function Card({
  apiKey,
  initialModel,
  provider,
}: {
  apiKey: string
  initialModel: string
  provider: ConnectAiProvider | null
}) {
  const [model, choose] = useState(initialModel)
  const checks = useConnectionChecks(
    provider ?? undefined,
    'https://compatible.invalid/v1',
    apiKey,
    model,
    true,
  )

  useImperativeHandle(ref, () => checks)

  return (
    <ConnectionChecks
      checks={checks}
      name={provider?.name ?? 'Other provider'}
      model={model}
      other={!provider}
      choose={choose}
      saving={false}
      blocked={blocked}
    />
  )
}

function fixture(provider: ConnectAiProvider | null = entry) {
  requests.length = 0
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const render = (apiKey = 'fixture-value', model = '') =>
    act(() =>
      root.render(<Card key={model} apiKey={apiKey} initialModel={model} provider={provider} />),
    )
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

  const select = async (label: string, value: string) => {
    if (label === 'Model') {
      const input = container.querySelector('input[aria-label="Search models"]')
      const setValue = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set

      assert.ok(input instanceof dom.HTMLInputElement && setValue)
      assert.equal(input.disabled, false)
      await act(async () => {
        input.focus()
        input.dispatchEvent(new dom.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
        setValue.call(input, value)
        input.dispatchEvent(new dom.Event('input', { bubbles: true }))
      })
      const option = [...dom.document.body.querySelectorAll<HTMLElement>('[role="option"]')].find(
        (row) => row.textContent === value,
      )

      assert.ok(option)
      await act(async () => option.click())

      return
    }
    const control = container.querySelector(`select[aria-label="${label}"]`)

    assert.ok(control instanceof dom.HTMLSelectElement)
    assert.equal(control.disabled, false)
    assert.ok([...control.options].some((option) => option.value === value))
    await act(async () => {
      control.value = value
      control.dispatchEvent(new dom.Event('change', { bubbles: true }))
    })
  }

  const close = async () => {
    await act(() => root.unmount())
    container.remove()
  }

  return { render, click, select, container, close }
}

test('a key the form already refused leaves every check button off', async () => {
  const ui = fixture()

  blocked = true
  try {
    await ui.render()
    const buttons = [...ui.container.querySelectorAll('button')]

    assert.ok(buttons.length > 0)
    assert.ok(buttons.every((button) => button.disabled))
    assert.equal(requests.length, 0)
  } finally {
    blocked = false
    ui.close()
  }
})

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
    await ui.select('Model', 'listed-b')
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
    const input = ui.container.querySelector('input')

    assert.ok(input instanceof dom.HTMLInputElement)
    await act(async () => {
      const setValue = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set

      assert.ok(setValue)
      setValue.call(input, 'manual')
      input.dispatchEvent(new dom.Event('input', { bubbles: true }))
    })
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
    await ui.select('Model', 'first')
    assert.equal(read().value?.models[0], 'first')
  } finally {
    await ui.close()
  }
})

test('the Vercel card saves Token Pass models first when its catalog lists them among others', async () => {
  const provider = CONNECT_AI_PROVIDERS.find(({ id }) => id === 'vercel-ai-gateway')

  assert.ok(provider)
  const ui = fixture(provider)

  try {
    await ui.render('fixture-value')
    respond = async ({ action }) => {
      if (action === 'list')
        return {
          status: 'ok',
          models: ['other/a', 'deepseek/deepseek-v4.1-flash', 'zai/glm-5.3'],
        }
      if (action === 'key') return { status: 'ok' }

      return { status: 'cancelled' }
    }
    await ui.click('Fetch models')
    await ui.click('Test key')
    assert.equal(read().selected, 'zai/glm-5.3')
    assert.deepEqual(read().value?.models, ['zai/glm-5.3', 'deepseek/deepseek-v4.1-flash'])
  } finally {
    await ui.close()
  }
})

const parityCases = [
  ['maritaca', 'openai-chat', ['fixture-other', 'S5-br-sp', 'S5'], ['S5', 'S5-br-sp']],
  ['fireworks', 'openai-chat', ['fixture-fw-a', 'fixture-fw-b'], ['fixture-fw-a', 'fixture-fw-b']],
  [
    'kimi',
    'openai-chat',
    ['fixture-moon-a', 'fixture-moon-b'],
    ['fixture-moon-a', 'fixture-moon-b'],
  ],
  ['glm', 'openai-chat', ['fixture-glm-a', 'fixture-glm-b'], ['fixture-glm-a', 'fixture-glm-b']],
  ['openrouter', 'openai-chat', ['fixture-or-a', 'fixture-or-b'], ['fixture-or-a', 'fixture-or-b']],
  [
    'other',
    'openai-chat',
    ['fixture-chat-a', 'fixture-chat-b'],
    ['fixture-chat-a', 'fixture-chat-b'],
  ],
  [
    'other',
    'anthropic-messages',
    ['fixture-msg-a', 'fixture-msg-b'],
    ['fixture-msg-a', 'fixture-msg-b'],
  ],
] as const

for (const [card, protocol, listed, [first, second]] of parityCases) {
  test(`${card} (${protocol}) discovers, verifies, selects and requests tool proof separately`, async () => {
    const provider = card === 'other' ? null : CONNECT_AI_PROVIDERS.find(({ id }) => id === card)

    assert.notEqual(provider, undefined)
    const ui = fixture(provider)
    const sampleKey = 'synthetic-test-value'
    let proof: CheckResult = { status: 'cancelled' }
    let testKey: CheckResult = { status: 'key' }
    let discovery: CheckResult = { status: 'unreached' }

    respond = async ({ action }) => {
      if (action === 'list') return discovery
      if (action === 'key') return testKey

      return proof
    }
    try {
      await ui.render(sampleKey)
      if (card === 'other') await ui.select('Protocol', protocol)
      assert.equal(requests.length, 0)
      assert.equal(read().value, undefined)

      await ui.click('Fetch models')
      assert.match(ui.container.textContent, /Could not reach.*Check your internet connection/u)
      assert.ok(ui.container.textContent.includes(provider?.name ?? 'Other provider'))
      discovery = { status: 'api' }
      await ui.click('Fetch models')
      assert.match(ui.container.textContent, /answered in an unexpected way/u)
      assert.equal(read().value, undefined)
      discovery = { status: 'ok', models: [...listed] }
      await ui.click('Fetch models')
      assert.equal(read().selected, first)
      assert.equal(read().value, undefined)
      await ui.click('Test key')
      assert.match(ui.container.textContent, /did not accept this key/u)
      assert.equal(read().value, undefined)
      testKey = { status: 'ok' }
      await ui.click('Test key')
      assert.match(ui.container.textContent, /Key accepted/u)
      assert.deepEqual(read().value?.models, [first, second])
      await ui.select('Model', second)
      assert.deepEqual(read().value?.models, [second, first])
      assert.deepEqual(
        requests.map(({ action }) => action),
        ['list', 'list', 'list', 'key', 'key'],
      )
      assert.ok(
        requests.every(
          (request) =>
            request.protocol === protocol &&
            request.baseUrl === (provider?.baseUrl ?? 'https://compatible.invalid/v1'),
        ),
      )

      await ui.click('Test tools')
      assert.equal(read().results.tools, undefined)
      assert.doesNotMatch(ui.container.textContent, /No tool was run/u)
      proof = { status: 'ok' }
      await ui.click('Test tools')
      assert.match(ui.container.textContent, /No tool was run/u)
      assert.equal(requests.at(-1)?.action, 'tools')
      assert.equal(requests.at(-1)?.model, second)
      assert.ok(!ui.container.textContent.includes(sampleKey), 'The UI must not show the key')
    } finally {
      await ui.close()
    }
  })
}

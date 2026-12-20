// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { ModelControl } from '../../components/agent/panel/ModelSelector'
import type { LocalEngine } from '../engine/contract'

let engine: LocalEngine | null = null

mock.module('../engine/useEngineOffer', () => ({ useEngineOffer: () => ({ data: engine }) }))

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')
const { useModelRetirementNotice } = await import('./useModelRetirementNotice')
const { retirementDate } = await import('./retirement')
const { locale } = await import('../../i18n')

const snapshot = 'claude-opus-4-5-20251101'
const profile = (over: Partial<LocalEngine['profiles'][number]> = {}) => ({
  instanceId: 'inst-a',
  primary: true as const,
  label: 'Anthropic',
  card: 'anthropic' as const,
  model: snapshot,
  kind: 'card' as const,
  ready: true,
  runtimeId: 'rt-direct',
  ...over,
})

function control(model: string, runtimeId = 'rt-direct') {
  const calls = { open: [] as boolean[], select: 0 }
  const value = {
    data: {
      status: 'ready',
      options: [
        {
          id: 'model',
          name: 'Model',
          kind: 'model',
          currentValue: model,
          options: [
            { value: snapshot, name: 'Claude Opus 4.5' },
            { value: 'claude-opus-5-5', name: 'Claude Opus 5.5' },
          ],
        },
      ],
    },
    loading: false,
    slow: false,
    saving: false,
    error: null,
    writeError: null,
    queued: null,
    open: false,
    runtimeId,
    setOpen: (open: boolean) => calls.open.push(open),
    select: () => {
      calls.select += 1
    },
    refresh: () => null,
  } as unknown as ModelControl

  return { value, calls }
}

function Host({ value }: { value: ModelControl }) {
  const { notice, reason } = useModelRetirementNotice(value)

  return createElement('div', { 'data-reason': reason ?? '' }, notice)
}

async function render(value: ModelControl) {
  const host = document.createElement('div')

  document.body.appendChild(host)
  const root = createRoot(host as unknown as Element)

  await act(async () => root.render(createElement(Host, { value })))

  return { host, unmount: () => act(() => root.unmount()) }
}

const RealDate = Date

async function at<T>(iso: string, run: () => Promise<T>) {
  const fixed = RealDate.parse(iso)

  globalThis.Date = class extends RealDate {
    constructor(...args: ConstructorParameters<typeof Date>) {
      super(...((args.length ? args : [fixed]) as [number]))
    }
    static readonly now = () => fixed
  } as DateConstructor
  try {
    return await run()
  } finally {
    globalThis.Date = RealDate
  }
}

test('before the cutoff, the direct card shows the date and keeps the choice', async () => {
  engine = { build: 't', profiles: [profile()] }
  const { value, calls } = control(snapshot)
  const view = await at('2026-12-20T12:00:00Z', () => render(value))
  const text = view.host.textContent ?? ''

  assert.ok(text.includes('Claude Opus 4.5 stops working on the Anthropic API on'))
  assert.ok(text.includes(retirementDate('2027-01-22T00:00:00Z', locale)))
  assert.equal(view.host.querySelector('[role="alert"]'), null)
  assert.equal(view.host.querySelector('[data-reason]')?.getAttribute('data-reason'), '')
  const button = [...view.host.querySelectorAll('button')].find(
    (node) => node.textContent === 'Choose another model',
  )

  await act(async () => button?.click())
  assert.deepEqual(calls.open, [true])
  assert.equal(calls.select, 0)
  await view.unmount()
})

test('after the cutoff, it says why and how to choose another, without changing the model', async () => {
  engine = { build: 't', profiles: [profile()] }
  const { value, calls } = control('claude-opus-4-5')
  const view = await at('2027-01-22T00:00:00Z', () => render(value))
  const alert = view.host.querySelector('[role="alert"]')

  assert.ok(alert?.textContent?.includes('was retired from the Anthropic API.'))
  assert.ok(alert?.textContent?.includes('Choose another model to send.'))
  assert.match(
    view.host.querySelector('[data-reason]')?.getAttribute('data-reason') ?? '',
    /was retired from the Anthropic API\.$/,
  )
  assert.equal(calls.select, 0)
  assert.equal(value.data?.options[0]?.currentValue, 'claude-opus-4-5')
  await view.unmount()
})

test('a gateway with the same model, an unknown connection or another model shows nothing', async () => {
  const cases: [LocalEngine | null, string, string][] = [
    [
      { build: 't', profiles: [profile({ card: 'openrouter', runtimeId: 'rt-gw' })] },
      snapshot,
      'rt-gw',
    ],
    [{ build: 't', profiles: [profile({ card: 'other' })] }, snapshot, 'rt-direct'],
    [{ build: 't', profiles: [profile()] }, snapshot, 'rt-elsewhere'],
    [null, snapshot, 'rt-direct'],
    [{ build: 't', profiles: [profile()] }, 'claude-opus-5-5', 'rt-direct'],
  ]

  for (const [offer, model, runtimeId] of cases) {
    engine = offer
    const view = await at('2027-02-01T00:00:00Z', () => render(control(model, runtimeId).value))

    assert.equal(view.host.textContent, '', JSON.stringify({ model, runtimeId }))
    assert.equal(view.host.querySelector('[data-reason]')?.getAttribute('data-reason'), '')
    await view.unmount()
  }
})

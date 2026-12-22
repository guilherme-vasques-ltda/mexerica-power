// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { ModelControl } from '../../components/agent/panel/ModelSelector'
import type { LocalEngine } from '../engine/contract'

let engine: LocalEngine | null = null

mock.module('../../hooks/useLocalRuntimeState', () => ({ useLocalRuntimeState: () => null }))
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
const { queryClient } = await import('../../lib/query/client')
const { queryKeys } = await import('../../lib/query/keys')
const { indexCatalog } = await import('../model-catalog/match')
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

const publicModel = (id: string, successors?: string[]) => ({
  id,
  provider: 'anthropic',
  name: id,
  isNew: false,
  retired: Boolean(successors),
  successors: successors ?? [],
})

function listsWithout(retired: string, successors: string[]) {
  engine = null
  localStorage.clear()
  queryClient.setQueryData(
    queryKeys.modelCatalog('team-1'),
    indexCatalog([
      publicModel(retired, successors),
      publicModel('anthropic/claude-opus-5-5'),
      publicModel('anthropic/claude-opus-5-6'),
    ]),
  )
}

const button = (host: HTMLElement, name: string) =>
  [...host.querySelectorAll('button')].find(
    (node) => node.textContent === name || node.getAttribute('aria-label') === name,
  )

test('a model gone from the public lists suggests one the connection has, and waits for a click', async () => {
  listsWithout('anthropic/claude-opus-4-5', [
    'anthropic/claude-opus-5-6',
    'anthropic/claude-opus-5-5',
  ])
  const { value, calls } = control(snapshot)
  const picks: unknown[] = []
  const view = await render({
    ...value,
    teamId: 'team-1',
    select: (pick) => picks.push(pick),
  } as ModelControl)

  assert.ok(view.host.textContent?.includes('Claude Opus 4.5 is no longer in the public model'))
  assert.equal(view.host.querySelector('[role="alert"]'), null)
  assert.equal(view.host.querySelector('[data-reason]')?.getAttribute('data-reason'), '')
  assert.deepEqual(picks, [])
  await act(async () => button(view.host, 'Choose another model')?.click())
  assert.deepEqual(calls.open, [true])
  assert.deepEqual(picks, [])
  await act(async () => button(view.host, 'Use Claude Opus 5.5')?.click())
  assert.deepEqual(picks, [{ configId: 'model', value: 'claude-opus-5-5' }])
  await view.unmount()
})

test('with no successor in the connection, it only offers the picker', async () => {
  listsWithout('anthropic/claude-opus-4-5', ['anthropic/claude-opus-5-6'])
  const view = await render({ ...control(snapshot).value, teamId: 'team-1' })

  assert.ok(button(view.host, 'Choose another model'))
  assert.ok(!view.host.textContent?.includes('Use '))
  await view.unmount()
})

test('keeping the model puts the notice away for good', async () => {
  listsWithout('anthropic/claude-opus-4-5', [])
  const value = { ...control(snapshot).value, teamId: 'team-1' }
  const view = await render(value)

  await act(async () => button(view.host, 'Keep this model')?.click())
  assert.equal(view.host.textContent, '')
  await view.unmount()
  const again = await render(value)

  assert.equal(again.host.textContent, '')
  await again.unmount()
})

test('the Anthropic date speaks first on the direct card', async () => {
  listsWithout('anthropic/claude-opus-4-5', ['anthropic/claude-opus-5-5'])
  engine = { build: 't', profiles: [profile()] }
  const view = await at('2026-12-20T12:00:00Z', () =>
    render({ ...control(snapshot).value, teamId: 'team-1' }),
  )

  assert.ok(view.host.textContent?.includes('stops working on the Anthropic API on'))
  assert.ok(!view.host.textContent?.includes('public model lists'))
  await view.unmount()
})

import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { AgentDevice } from '../../api/device-types'
import type { AppSelectOption } from '../../components/ui/select'

const dom = new Window()
const calls: unknown[][] = []
const errors: string[] = []
let refuse = false

for (const [key, value] of Object.entries({
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  Event: dom.Event,
  Element: dom.Element,
  Node: dom.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })
Object.defineProperty(dom, 'api', {
  configurable: true,
  value: {
    mexericaSetBoxIdle: async (...args: [string, string, number]) => {
      calls.push(args)
      if (refuse) throw new Error('offline')

      return { minutes: args[2] }
    },
  },
})
Object.defineProperty(globalThis, 'window', { configurable: true, value: dom })
mock.module('../../components/ui/toast', () => ({
  toast: { apiError: (title: string) => errors.push(title) },
}))
let pick: (value: string) => void = () => {}

mock.module('../../components/ui/select', () => ({
  AppSelect: ({
    value,
    options,
    onValueChange,
  }: {
    value: string
    options: AppSelectOption[]
    onValueChange: (value: string) => void
  }) => {
    pick = onValueChange

    return (
      <output data-value={value}>{options.map((option) => String(option.value)).join(',')}</output>
    )
  },
}))

const { BoxIdleCard, BoxIdleNotice } = await import('./BoxIdle')

const device = (idle?: { minutes: number; startsAt?: string }) =>
  ({
    deviceId: 'b1',
    label: 'Box',
    box: { provider: 'instabox', state: 'running', ...(idle ? { idle } : {}) },
  }) as unknown as AgentDevice

async function shown(node: React.ReactNode) {
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  await act(async () => {
    createRoot(container as unknown as HTMLElement).render(node)
  })

  return container
}

beforeEach(() => {
  calls.length = 0
  errors.length = 0
  refuse = false
})

test('the choice is saved, and keeping it on says what that means', async () => {
  let changed = 0
  const card = await shown(
    <BoxIdleCard device={device({ minutes: 15 })} teamId="t1" onChanged={() => changed++} />,
  )

  assert.equal(card.querySelector('output')?.textContent, '5,15,30,60,0')
  assert.equal(card.querySelector('[role="status"]'), null)
  await act(async () => {
    pick('0')
  })
  assert.deepEqual(calls, [['b1', 't1', 0]])
  assert.equal(card.querySelector('output')?.getAttribute('data-value'), '0')
  assert.match(card.querySelector('[role="status"]')?.textContent ?? '', /730/)
  assert.equal(changed, 1)
})

test('a refused change says so and keeps the saved choice', async () => {
  refuse = true
  const card = await shown(
    <BoxIdleCard device={device({ minutes: 20 })} teamId="t1" onChanged={() => {}} />,
  )

  assert.equal(card.querySelector('output')?.textContent, '5,15,20,30,60,0')
  await act(async () => {
    pick('60')
  })
  assert.equal(card.querySelector('output')?.getAttribute('data-value'), '20')
  assert.equal(errors.length, 1)
})

test('an older server, or another account, shows neither card nor notice', async () => {
  const none = await shown(
    <>
      <BoxIdleCard device={device()} teamId="t1" onChanged={() => {}} />
      <BoxIdleNotice device={device()} />
      <BoxIdleNotice device={device({ minutes: 15 })} />
    </>,
  )

  assert.equal(none.textContent, '')
})

test('the notice says when it starts', async () => {
  const notice = await shown(
    <BoxIdleNotice device={device({ minutes: 15, startsAt: '2026-12-29T12:00:00.000Z' })} />,
  )

  assert.match(notice.textContent ?? '', /2026/)
  assert.match(notice.textContent ?? '', /15/)
})

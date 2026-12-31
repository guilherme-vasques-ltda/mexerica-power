// The card of an Agent's batch for fal.ai, with made-up answers from the server.
import assert from 'node:assert/strict'

import { afterEach, beforeEach, describe, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const ID = '3f2b8c1e-5a4d-4e6f-8a7b-1c2d3e4f5a6b'
const page = new Window()
const item = {
  model: 'kling/v4.5-preview/image-to-video',
  prompt: 'A street market at dawn',
  settings: [{ name: 'duration', value: '5' }],
  files: 1,
}
const waiting = { id: ID, state: 'waiting', count: 1, digest: 'd1', costUsd: 1.23, items: [item] }
let batch: Record<string, unknown> = waiting
let asked: Record<string, unknown>[] = []
let refuse = false

function answer(op: Record<string, unknown>) {
  asked.push(op)
  if (op.kind === 'batch') return Promise.resolve(batch)
  if (refuse) return Promise.reject(new Error('refused'))
  batch = { ...batch, state: op.kind === 'approveBatch' ? 'approved' : 'refused' }

  return Promise.resolve(batch)
}

Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  window: Object.assign(page, {
    api: new Proxy(
      { apiUrlSync: () => 'https://images.example.test', mexericaImages: answer },
      { get: (api, name) => Reflect.get(api, name) ?? (() => new Promise(() => {})) },
    ),
  }),
  document: page.document,
  HTMLElement: page.HTMLElement,
  localStorage: {
    getItem: (name: string) => (name === 'nuphos.locale' ? 'en' : null),
    setItem: () => undefined,
  },
})
const { createRoot } = await import('react-dom/client')
const { QueryClientProvider } = await import('@tanstack/react-query')
const { queryClient } = await import('../../lib/query/client')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { ConnectCardContext } = await import('../../components/agent/panel/connectCardContext')
const { FalBatchToolPart } = await import('./FalBatchCard')
const { falBatchId, parseFalBatch } = await import('./fal-batch')

const part = { toolName: 'mexerica_fal_batch', input: { mexericaFalBatch: { batchId: ID } } }
let sent: string[] = []
let place: HTMLElement
let root: ReturnType<typeof createRoot>

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)))

async function show(taken = true) {
  const send = (text: string) => {
    sent.push(text)

    return taken
  }

  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(
          CurrentUserContext.Provider,
          { value: { id: 'user-1' } as never },
          createElement(
            ConnectCardContext.Provider,
            { value: { send } },
            createElement(FalBatchToolPart, { part }),
          ),
        ),
      ),
    ),
  )
  await settle()
}
const button = (label: string) =>
  [...place.querySelectorAll('button')].find((one) => one.textContent === label)

async function press(label: string) {
  await act(async () => button(label)?.click())
  await settle()
}
const decisions = () => asked.filter(({ kind }) => kind !== 'batch')

beforeEach(() => {
  batch = waiting
  asked = []
  sent = []
  refuse = false
  place = page.document.createElement('div') as never
  page.document.body.append(place as never)
  root = createRoot(place)
})
afterEach(async () => {
  await act(async () => root.unmount())
  place.remove()
  queryClient.clear()
})

describe('a batch for fal.ai', () => {
  test('says how many videos, the model, the cost and the content', async () => {
    await show()
    for (const said of [/Videos1/, /kling\/v4\.5-preview/, /\$1\.23/, /street market at dawn/])
      assert.match(place.textContent!, said)
  })

  test('a request for several videos is counted as a request', async () => {
    batch = { ...waiting, items: [{ ...item, settings: [{ name: 'num_videos', value: '4' }] }] }
    await show()
    assert.match(place.textContent!, /Requests1/)
  })

  test('approves exactly what it shows, and tells the Agent', async () => {
    await show()
    await press('Approve batch')
    assert.deepEqual(decisions(), [{ kind: 'approveBatch', batchId: ID, digest: 'd1' }])
    assert.equal(sent.length, 1)
    assert.match(place.textContent!, /Batch approved.*The Agent was told/)
  })

  test('asks the person to write when the Agent could not be told', async () => {
    await show(false)
    await press('Approve batch')
    assert.match(place.textContent!, /Batch approved.*Write to the Agent/)
  })

  test('refused, it tells nobody it was approved', async () => {
    await show()
    await press('Refuse batch')
    assert.deepEqual(decisions(), [{ kind: 'refuseBatch', batchId: ID }])
    assert.deepEqual(sent, [])
    assert.match(place.textContent!, /Batch refused.*Nothing was sent/)
  })

  test('an approval the server refused stays open and tells the Agent nothing', async () => {
    refuse = true
    await show()
    await press('Approve batch')
    assert.deepEqual(sent, [])
    assert.ok(button('Approve batch'))
  })

  test('says when the cost is unknown', async () => {
    batch = { ...waiting, costUsd: null }
    await show()
    assert.match(place.textContent!, /Cost not provided/)
  })

  test('cannot be approved while incomplete, expired or replaced', async () => {
    for (const state of ['preparing', 'expired', 'replaced']) {
      batch = { ...waiting, state }
      queryClient.clear()
      await show()
      assert.equal(button('Approve batch'), undefined)
    }
  })

  test('an answer with a part missing is never shown for approval', () => {
    for (const broken of [{ count: 2 }, { costUsd: undefined }, { items: [{ model: 'a/b' }] }])
      assert.throws(() => parseFalBatch({ ...waiting, ...broken }))
    assert.equal(falBatchId({ ...part, toolName: 'mcp__other__mexerica_fal_batch' }), null)
  })
})

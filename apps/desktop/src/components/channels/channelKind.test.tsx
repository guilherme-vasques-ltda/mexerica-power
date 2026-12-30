// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'

import type { Root } from 'react-dom/client'

const dom = new Window()

Object.assign(globalThis, {
  window: dom,
  document: dom.document,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
})

let answer: () => Promise<{ kind?: string }> = async () => ({})
let asked = 0

void mock.module('../../api', () => ({
  api: {
    agentGetConversation: () => {
      asked++

      return answer()
    },
  },
}))

const { act } = await import('react')
const { createRoot } = await import('react-dom/client')
const { atlasError } = await import('../../api/errors')
const { setStorageAccount } = await import('../../app/accountStorage')
const { keepKind, keptKind } = await import('../../mexerica/opening/kept')
const { queryClient } = await import('../../lib/query/client')
const { useIsChannel } = await import('./channelKind')
let root: Root | undefined

setStorageAccount('nina@https://a.example')
Object.assign(dom, { api: {} })

function Kind({ id }: { id: string }) {
  return <p>{String(useIsChannel('t1', id))}</p>
}

async function show(id: string) {
  const place = dom.document.createElement('div')
  const shown: (string | null)[] = []

  asked = 0
  root = createRoot(place as unknown as HTMLElement)
  act(() => root!.render(<Kind id={id} />))
  shown.push(place.textContent)
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)))
  shown.push(place.textContent)

  return shown
}

afterEach(() => act(() => root?.unmount()))

test('a kept kind shows at once, and only a refusal of the chat changes it', async () => {
  keepKind('bot', true)
  answer = () => Promise.reject(new Error('fetch failed'))
  assert.deepEqual(await show('bot'), ['true', 'true'])
  act(() => root?.unmount())
  answer = () =>
    Promise.reject(atlasError({ code: 'not_found', message: 'Conversation not found' }))
  assert.deepEqual(await show('bot'), ['true', 'false'])
  assert.equal(keptKind('bot'), undefined)
})

test('with no connection, a kept channel is asked about again until the server answers', async () => {
  keepKind('later', true)
  answer = () => Promise.reject(new Error('fetch failed'))
  const later: (() => void)[] = []
  const real = dom.setTimeout

  dom.setTimeout = ((run: () => void) => later.push(run)) as unknown as typeof real
  try {
    const place = dom.document.createElement('div')

    root = createRoot(place as unknown as HTMLElement)
    await act(async () => root!.render(<Kind id="later" />))
    assert.equal(place.textContent, 'true')
    answer = () => Promise.reject(atlasError({ code: 'forbidden', message: 'No' }))
    await act(async () => later.shift()?.())
    await act(async () => later.shift()?.())
    assert.equal(place.textContent, 'false')
  } finally {
    dom.setTimeout = real
  }
})

test('a kept task is not asked about, and a chat never seen is', async () => {
  keepKind('task', false)
  assert.deepEqual(await show('task'), ['false', 'false'])
  assert.equal(asked, 0)
  act(() => root?.unmount())
  answer = async () => ({ kind: 'channel' })
  assert.deepEqual(await show('new'), ['undefined', 'true'])
  assert.equal(asked, 1)
})

test('with no kind remembered, the list this computer kept tells it', async () => {
  const listed = [{ sessionId: 'listed', kind: 'channel' }]

  Object.assign(dom, { api: { mexericaKeptChats: () => Promise.resolve(listed) } })
  answer = () => Promise.reject(new Error('fetch failed'))
  queryClient.clear()
  assert.deepEqual(await show('listed'), ['undefined', 'true'])
})

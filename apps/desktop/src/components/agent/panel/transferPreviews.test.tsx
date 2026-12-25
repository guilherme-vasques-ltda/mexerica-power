import assert from 'node:assert/strict'

import { onlineManager, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { FileTransferGroup } from '../../../types'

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

const { api } = await import('../../../api')
const { createQueryClient } = await import('../../../lib/query/client')
const { TransferPreviews } = await import('./transferPreviews')
const { createRoot } = await import('react-dom/client')

/** The groups read, in order, and what the server answers each with: simulated, no network. */
let reads: string[] = []
let answer: (groupId: string) => Promise<FileTransferGroup>

api.fileTransferResolve = ({ groupId }) => {
  reads.push(groupId)

  return answer(groupId)
}

/** Each read signs a new link, as the server does. */
const pictures = (groupId: string, ...names: string[]) =>
  Promise.resolve({
    groupId,
    files: names.map((name) => ({
      id: `f-${name}`,
      fileName: `${name}.png`,
      contentType: 'image/png',
      status: 'ready',
      downloadUrl: `https://files.test/${name}?read=${String(reads.length)}`,
    })),
  } as unknown as FileTransferGroup)
const picture = (groupId: string) => pictures(groupId, groupId)
const down = () => Promise.reject(new Error('AtlasHttpError: HTTP 502'))
const refused = (code: string) =>
  Promise.reject(new Error(`__ATLAS_API_ERROR__${JSON.stringify({ message: code, code })}`))

const wait = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
/** Past the app's one retry, which waits a second. */
const pastRetry = () => wait(1200)
const focus = async () => {
  await act(async () => {
    dom.dispatchEvent(new dom.Event('focus'))
  })
  await wait(5)
}

const realNow = Date.now
let unmount = () => Promise.resolve()

async function open(groups: string[]) {
  const box = dom.document.createElement('div')
  const root = createRoot(box as unknown as HTMLElement)
  const client = createQueryClient()
  const draw = async (groupIds: string[]) => {
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <TransferPreviews teamId="t" groupId={groupIds} expected={groupIds.length} />
        </QueryClientProvider>,
      )
    })
    await wait(5)
  }

  dom.document.body.append(box)
  reads = []
  unmount = () => act(async () => root.unmount())
  await draw(groups)

  return {
    draw,
    shown: () => [...box.querySelectorAll('img')].map((img) => img.getAttribute('src')),
    /** Squares still waiting for their picture. */
    empty: () => box.querySelectorAll('[title=""]').length,
    first: () => box.querySelector('img'),
    breakAll: () =>
      act(async () => {
        for (const img of box.querySelectorAll('img')) img.dispatchEvent(new dom.Event('error'))
      }),
    /** The message leaves the screen and comes back, as when its chat is opened again. */
    reopen: async () => {
      await act(async () => root.render(null))
      await wait(5)
      await draw(groups)
    },
  }
}

/** What the full-size viewer shows. */
const viewed = () =>
  dom.document.querySelector('[role="dialog"] img')?.getAttribute('src') ?? undefined

afterEach(async () => {
  await unmount()
  Date.now = realNow
  onlineManager.setOnline(true)
})

test('a picture whose read failed once shows by itself, and is not read again after', async () => {
  answer = (groupId) => (reads.length === 1 ? down() : picture(groupId))
  const row = await open(['a'])

  await pastRetry()
  assert.deepEqual(row.shown(), ['https://files.test/a?read=2'])
  Date.now = () => realNow() + 3_600_000
  await focus()
  assert.equal(reads.length, 2)
})

test('pictures of two messages that both failed come back on focus', async () => {
  answer = down
  const row = await open(['a', 'b'])

  await pastRetry()
  assert.deepEqual(row.shown(), [])
  answer = picture
  await focus()
  assert.equal(row.shown().length, 2)
})

test('pictures that are gone are read once, however often the window is focused', async () => {
  const codes = ['transfer_expired', 'transfer_not_found', 'not_found', 'forbidden']

  answer = (groupId) => refused(codes[Number(groupId)] ?? '')
  await open(codes.map((_, i) => String(i)))
  await pastRetry()
  for (let i = 0; i < 3; i++) await focus()

  assert.equal(reads.length, codes.length)
})

test('pictures of two messages are drawn together, and one that fails does not hold the other', async () => {
  const late = Promise.withResolvers<FileTransferGroup>()

  answer = (groupId) => (groupId === 'a' ? picture(groupId) : late.promise)
  const row = await open(['a', 'b'])

  assert.deepEqual([row.shown().length, row.empty()], [0, 2])
  await act(async () => late.reject(new Error('AtlasHttpError: HTTP 502')))
  await wait(5)
  assert.deepEqual([row.shown().length, row.empty()], [1, 0])
})

test('a message drawn again signs new links', async () => {
  answer = picture
  const row = await open(['a'])

  await row.reopen()
  assert.deepEqual(row.shown(), ['https://files.test/a?read=2'])
})

test('pictures of one message that break together are read again once', async () => {
  answer = (groupId) => pictures(groupId, 'x', 'y', 'z')
  const row = await open(['a'])

  Date.now = () => realNow() + 61_000
  await row.breakAll()
  await wait(5)
  assert.equal(reads.length, 2)
})

test('one more group leaves the pictures on screen as they are', async () => {
  answer = picture
  const row = await open(['a'])
  const before = row.shown()

  answer = () => Promise.withResolvers<FileTransferGroup>().promise
  await row.draw(['a', 'b'])
  assert.deepEqual(row.shown(), before)
  assert.equal(row.empty(), 0)
  assert.deepEqual(reads, ['a', 'b'])
})

test('a group that comes late does not change the picture open full size', async () => {
  answer = (groupId) => (groupId === 'a' ? down() : picture(groupId))
  const row = await open(['a', 'b'])

  await pastRetry()
  await act(async () => (row.first()?.parentElement as unknown as HTMLElement).click())
  assert.match(viewed() ?? '', /test\/b/)
  answer = picture
  await focus()
  assert.equal(row.shown().length, 2)
  assert.match(viewed() ?? '', /test\/b/)
})

test('the picture open full size stays visible when a group that failed comes late', async () => {
  answer = (groupId) => (groupId === 'a' ? down() : picture(groupId))
  const row = await open(['a', 'b'])

  await pastRetry()
  await act(async () => (row.first()?.parentElement as unknown as HTMLElement).click())
  const full = dom.document.querySelector('[role="dialog"] img') as unknown as HTMLImageElement

  Object.defineProperty(full, 'naturalWidth', { configurable: true, value: 800 })
  Object.defineProperty(full, 'naturalHeight', { configurable: true, value: 600 })
  await act(async () => {
    full.dispatchEvent(new dom.Event('load') as unknown as Event)
  })
  assert.equal(full.style.visibility, 'visible')
  answer = picture
  await focus()
  assert.equal(row.shown().length, 2)
  // The same element, so the browser does not load it again.
  assert.equal(dom.document.querySelector('[role="dialog"] img') as unknown, full)
  assert.match(viewed() ?? '', /test\/b/)
  assert.equal(full.style.visibility, 'visible')
})

test('a link that breaks after its minutes is replaced, and a failed try goes again on focus', async () => {
  answer = picture
  const row = await open(['a'])

  await row.breakAll()
  // Broken right after it was signed: not expired, so not read again.
  assert.equal(reads.length, 1)
  Date.now = () => realNow() + 61_000
  answer = down
  await row.breakAll()
  await pastRetry()
  // Meanwhile what was on screen stays.
  assert.deepEqual(row.shown(), ['https://files.test/a?read=1'])
  answer = picture
  await focus()
  assert.deepEqual(row.shown(), ['https://files.test/a?read=4'])
  answer = () => refused('forbidden')
  Date.now = () => realNow() + 130_000
  await row.breakAll()
  await wait(5)
  assert.deepEqual(row.shown(), [])
})

test('without a network the pictures are still asked for, and once it is back what failed is', async () => {
  onlineManager.setOnline(false)
  answer = down
  const row = await open(['a'])

  assert.equal(row.empty(), 0)
  await pastRetry()
  answer = picture
  await act(async () => onlineManager.setOnline(true))
  await wait(5)
  assert.deepEqual(row.shown(), ['https://files.test/a?read=3'])
})

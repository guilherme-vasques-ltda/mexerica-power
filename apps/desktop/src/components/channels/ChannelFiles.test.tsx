import assert from 'node:assert/strict'

import { onlineManager, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { FileTransferGroup } from '../../types'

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

const { api } = await import('../../api')
const { createQueryClient } = await import('../../lib/query/client')
const { PushedFiles } = await import('./ChannelFiles')
const { createRoot } = await import('react-dom/client')

/** The groups read, in order, and what the server answers each with. */
let reads: string[] = []
let answer: (groupId: string) => Promise<FileTransferGroup>

api.fileTransferResolve = ({ groupId }) => {
  reads.push(groupId)

  return answer(groupId)
}

const file = (groupId: string) =>
  Promise.resolve({
    groupId,
    direction: 'download',
    status: 'ready',
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    files: [
      {
        id: `f-${groupId}`,
        fileName: `${groupId}.pdf`,
        relPath: `${groupId}.pdf`,
        size: 10,
        contentType: 'application/pdf',
        status: 'ready',
      },
    ],
  } as unknown as FileTransferGroup)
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

let unmount = () => Promise.resolve()

/** Posts mounted as the chat mounts them, one `PushedFiles` for each list of groups. */
async function open(...posts: string[][]) {
  const box = dom.document.createElement('div')
  const root = createRoot(box as unknown as HTMLElement)

  dom.document.body.append(box)
  reads = []
  unmount = () => act(async () => root.unmount())
  await act(async () => {
    root.render(
      <QueryClientProvider client={createQueryClient()}>
        {posts.map((groupIds, i) => (
          <PushedFiles key={i} teamId="t" channelId="c" groupIds={groupIds} />
        ))}
      </QueryClientProvider>,
    )
  })
  await wait(5)

  return box
}

afterEach(async () => {
  await unmount()
  onlineManager.setOnline(true)
})

test('a file whose read failed once shows by itself, and is not read again after', async () => {
  answer = (groupId) => (reads.length === 1 ? down() : file(groupId))
  const box = await open(['a'])

  await pastRetry()
  assert.match(box.textContent, /a\.pdf/)
  await focus()
  assert.equal(reads.length, 2)
})

test('files that are gone are read once, however often the window is focused', async () => {
  const codes = ['transfer_expired', 'transfer_not_found', 'not_found', 'forbidden']

  answer = (groupId) => refused(codes[Number(groupId) % codes.length] ?? '')
  await open(...Array.from({ length: 30 }, (_, i) => [String(i)]))
  for (let i = 0; i < 5; i++) await focus()

  assert.equal(reads.length, 30)
})

test('a group that fails never hides the other, nor draws it ahead', async () => {
  const failing: (() => void)[] = []
  const failLast = () => act(async () => failing.at(-1)?.())

  answer = (groupId) =>
    groupId === 'a'
      ? file(groupId)
      : new Promise((_, reject) => {
          failing.push(() => reject(new Error('AtlasHttpError: HTTP 502')))
        })
  // The same group named twice is one file.
  const box = await open(['a', 'b', 'a'])

  assert.equal(box.textContent, '')
  await failLast()
  await wait(5)
  const shown = box.textContent

  assert.equal(shown.match(/a\.pdf/g)?.length, 1)
  await pastRetry()
  await failLast()
  // Read again on focus: while it waits for an answer the other file stays.
  await focus()
  assert.deepEqual(reads, ['a', 'b', 'b', 'b'])
  assert.equal(box.textContent, shown)
  answer = file
  await failLast()
  await pastRetry()
  assert.match(box.textContent, /a\.pdf.*b\.pdf/)
})

test('without a network the files are still asked for, and once it is back what failed is', async () => {
  onlineManager.setOnline(false)
  answer = (groupId) => (groupId === 'local' ? file(groupId) : down())
  const box = await open(['local'], ['far'])

  assert.match(box.textContent, /local\.pdf/)
  await pastRetry()
  answer = file
  await act(async () => onlineManager.setOnline(true))
  await wait(5)
  assert.match(box.textContent, /far\.pdf/)
  assert.deepEqual(reads, ['local', 'far', 'far', 'far'])
})

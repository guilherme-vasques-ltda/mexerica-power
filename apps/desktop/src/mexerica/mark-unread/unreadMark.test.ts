import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

// The server's side of the contract (apps/backend/src/mexerica/mark-unread), for one person.
type Server = {
  activitySeq: number
  readSeq: number
  version: number
  markSeq: number
  from?: string
}

const server = new Map<string, Server>()
const reads: [string, number, number | undefined][] = []
let offline = false

const state = (id: string) => {
  const { activitySeq, readSeq, version, markSeq, from } = server.get(id)!

  return {
    activitySeq,
    readSeq,
    unread: activitySeq > readSeq,
    ...(version > 0 && { readMarkVersion: version }),
    ...(from && readSeq < markSeq && { unreadFromMessageId: from }),
  }
}
const row = (id: string) =>
  ({ sessionId: id, teamId: 'team', canMarkUnread: true, ...state(id) }) as const
const mark = (id: string, from?: string) => {
  const current = server.get(id)!

  current.version += 1
  current.markSeq = current.activitySeq
  current.readSeq = Math.min(current.readSeq, current.activitySeq - 1)
  current.from = from

  return state(id)
}

Object.defineProperty(globalThis, 'window', {
  configurable: true,
  value: {
    api: {
      agentMarkConversationRead: async (
        id: string,
        seq: number,
        _team: string,
        version?: number,
      ) => {
        reads.push([id, seq, version])
        const current = server.get(id)!

        if (version === undefined || version >= current.version)
          current.readSeq = Math.max(current.readSeq, Math.min(seq, current.activitySeq))

        return state(id)
      },
      mexericaMarkUnread: async (id: string, from?: string) => {
        if (offline) throw new Error('offline')

        return mark(id, from)
      },
    },
  },
})
mock.module('react', {
  namedExports: {
    useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot(),
  },
})

const store = await import('../../lib/agentUnreadSessions.ts')
const { reopenDone, reopenTarget } = await import('./visits.ts')
const settle = () => new Promise((resolve) => setImmediate(resolve))
const list = (id: string) => store.receiveConversationReadStates([row(id)])
const fetchTranscript = (id: string) => store.receiveConversationReadStates([row(id)], true)
const unread = store.isMarkedUnread

/** A conversation read to its end, and open or not. */
function seed(id: string) {
  server.set(id, { activitySeq: 3, readSeq: 3, version: 0, markSeq: 0 })
  list(id)
}
async function open(id: string) {
  const close = store.registerSessionReader(id, () => true)

  fetchTranscript(id)
  await settle()

  return close
}

test('marked while open, it stays unread until the person leaves and comes back', async () => {
  seed('open')
  const close = await open('open')

  await store.markSessionUnread('open', 'reply')
  store.refreshSessionReader('open')
  fetchTranscript('open')
  await settle()
  assert.equal(unread('open'), true)
  assert.equal(store.unreadFrom('open'), 'reply')
  assert.equal(server.get('open')!.readSeq, 2)
  assert.equal(reopenTarget('open'), undefined, 'the person is already there')

  close()
  assert.equal(unread('open'), true)
  const leave = await open('open')

  assert.equal(server.get('open')!.readSeq, 3)
  assert.equal(unread('open'), false)
  assert.equal(reopenTarget('open'), 'reply')
  assert.equal(store.unreadFrom('open'), 'reply', 'the label stays for this visit')
  reopenDone('open')
  assert.equal(reopenTarget('open'), undefined)
  leave()
  assert.equal(store.unreadFrom('open'), undefined)
})

test('a mark from another device shows here, and an answer from before it does not undo it', () => {
  seed('elsewhere')
  const before = row('elsewhere')

  mark('elsewhere', 'reply')
  list('elsewhere')
  assert.equal(unread('elsewhere'), true)
  store.receiveConversationReadStates([before])
  assert.equal(unread('elsewhere'), true)
})

test('two windows on the same conversation: neither reads what was marked in the other', async () => {
  seed('twice')
  const close = await open('twice')

  mark('twice', 'reply')
  fetchTranscript('twice')
  store.refreshSessionReader('twice')
  await settle()
  assert.equal(unread('twice'), true)
  assert.equal(server.get('twice')!.readSeq, 2)
  close()
})

test('two views in one window: closing one is not leaving', async () => {
  seed('split')
  const closeFirst = await open('split')
  const closeSecond = await open('split')

  await store.markSessionUnread('split')
  closeFirst()
  store.refreshSessionReader('split')
  await settle()
  assert.equal(unread('split'), true)
  closeSecond()
})

test('a mark this device hears of only on opening is read then, and leads to its reply', async () => {
  seed('fresh')
  mark('fresh', 'reply')
  const close = await open('fresh')

  assert.deepEqual(reads.at(-1), ['fresh', 3, 1])
  assert.equal(server.get('fresh')!.readSeq, 3)
  assert.equal(reopenTarget('fresh'), 'reply')
  close()
})

test('a failed mark takes the highlight back and leaves the conversation as it was', async () => {
  seed('failed')
  const close = await open('failed')

  offline = true
  const marking = store.markSessionUnread('failed', 'reply')

  assert.equal(unread('failed'), true, 'it shows at once')
  await assert.rejects(marking)
  offline = false
  assert.equal(unread('failed'), false)
  assert.equal(store.unreadFrom('failed'), undefined)
  close()
})

test('marking as read takes the mark back without leaving', async () => {
  seed('undo')
  const close = await open('undo')

  await store.markSessionUnread('undo', 'reply')
  store.markSessionReadNow('undo')
  await settle()
  assert.equal(unread('undo'), false)
  assert.equal(store.unreadFrom('undo'), undefined)
  assert.equal(server.get('undo')!.readSeq, 3)
  close()
})

test('an older server announces nothing, so the action does not show', () => {
  store.receiveConversationReadStates([{ sessionId: 'old', activitySeq: 1, readSeq: 1 }])
  assert.equal(store.canMarkUnread('old'), false)
  seed('new')
  assert.equal(store.canMarkUnread('new'), true)
})

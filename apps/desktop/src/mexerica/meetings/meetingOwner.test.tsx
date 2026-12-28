import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'

const dom = new Window({ url: 'http://localhost/' })

for (const key of ['window', 'document', 'navigator', 'localStorage'] as const)
  Object.defineProperty(globalThis, key, {
    configurable: true,
    writable: true,
    value: Reflect.get(dom, key),
  })

/** The part of IndexedDB the app uses; `disk` outlives a page. */
const disk = new Map<number, unknown>()
let diskFull = false
let lastKey = 0

function fakeTransaction() {
  const transaction: { oncomplete?: () => void; onabort?: () => void; error?: Error } = {}
  const settle = (write: () => void) => {
    if (diskFull) transaction.error = new Error('QuotaExceededError')
    else write()
    queueMicrotask(() => (diskFull ? transaction.onabort : transaction.oncomplete)?.())
  }
  const store = {
    add: (value: unknown) => settle(() => disk.set(++lastKey, structuredClone(value))),
    put: (value: unknown, key: number) => settle(() => disk.set(key, structuredClone(value))),
    delete: (key: number) => settle(() => disk.delete(key)),
    openCursor() {
      const request: { onsuccess?: () => void; result?: unknown } = {}
      const kept = [...disk]
      const step = () => {
        const next = kept.shift()

        request.result = next ? { key: next[0], value: next[1], continue: step } : null
        request.onsuccess?.()
        if (!next) settle(() => {})
      }

      queueMicrotask(step)

      return request
    },
  }

  return Object.assign(transaction, { objectStore: () => store })
}

Object.defineProperty(globalThis, 'indexedDB', {
  configurable: true,
  value: {
    open() {
      const request: { onsuccess?: () => void; result: unknown } = {
        result: { transaction: fakeTransaction, close() {}, createObjectStore() {} },
      }

      queueMicrotask(() => request.onsuccess?.())

      return request
    },
  },
})

/** Meetings another window shows now. */
const elsewhere = new Set<string>()

Object.defineProperty(navigator, 'locks', {
  configurable: true,
  value: {
    request: async (name: string, _options: unknown, work: () => unknown) => {
      if (elsewhere.has(name)) throw new Error('TimeoutError')
      await work()
    },
  },
})

class FakeRecorder {
  state = 'inactive'
  mimeType = 'audio/webm'
  ondataavailable: ((event: { data: Blob }) => void) | null = null
  private readonly stopListeners: (() => void)[] = []
  start() {
    this.state = 'recording'
  }
  addEventListener(type: string, listener: () => void) {
    if (type === 'stop') this.stopListeners.push(listener)
  }
  stop() {
    this.state = 'inactive'
    this.ondataavailable?.({ data: new Blob(['what Ana said']) })
    for (const listener of this.stopListeners) listener()
  }
}

Object.defineProperty(globalThis, 'MediaRecorder', { configurable: true, value: FakeRecorder })
Object.defineProperty(navigator, 'mediaDevices', {
  configurable: true,
  value: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) },
})
let server = 'https://example.invalid'
let offline = true
const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

Object.assign(window, {
  api: {
    apiUrlSync: () => server,
    globalDictationMic: async () => ({ ok: true }),
    meetingUnsaved: async () => {},
    // The account that recorded is no longer the one in use: every request of its page is refused.
    voiceTranscribe: async () => {
      if (offline) throw new Error('The account changed. Try again.')

      return { text: 'what Ana said' }
    },
    mexericaPersonalNotes: async () =>
      offline
        ? { ok: false, status: 404 }
        : { ok: false, status: 409, code: 'personal_notes_gone' },
  },
})
mock.module('../../lib/analytics', () => ({ activeTeam: () => 'team-a' }))
mock.module('../personal-notes/actions', () => ({
  fieldsOf: (note: unknown) => note,
  apply: async () => {
    if (offline) throw new Error('refused')

    return { rev: 1 }
  },
}))
mock.module('../../components/ui/toast', () => ({
  toast: { info() {}, error() {}, success() {} },
}))

const session = await import('./localMeetingSession')
const { putMeetingAway, returnKeptMeeting } = await import('./meetingOwner')
const { setStorageAccount } = await import('../../app/accountStorage')

/** The page `userId` opens: nothing in memory survives from the one before. */
function openPage(userId: string) {
  session.cancelLocalMeeting()
  setStorageAccount(`${userId}@example.invalid`)
}

async function record(userId: string, title = 'January order') {
  const started = await session.startLocalMeeting({
    scope: { server, teamId: 'team-a', userId },
    title,
    participants: [],
    consentConfirmed: true,
  })

  assert.equal(started, true)
}

const phase = () => session.getLocalMeetingSnapshot().phase
const shown = () => session.recoveryForActiveTeam()

beforeEach(() => {
  server = 'https://example.invalid'
  disk.clear()
  elsewhere.clear()
  diskFull = false
  offline = true
  openPage('ana')
})

test('a kept meeting belongs to the person who recorded it, not to the whole team', async () => {
  await record('ana')
  await session.stopAndSaveLocalMeeting()
  assert.ok(shown()?.audioBlob)
  setStorageAccount('bia@example.invalid')
  assert.equal(shown(), null)
  setStorageAccount('ana@example.invalid')
  assert.ok(shown())
})

test('a recording cut by an account change comes back, with its audio, only to who made it', async () => {
  await record('ana')
  await putMeetingAway()
  assert.equal(phase(), 'idle')
  assert.equal(shown(), null)

  openPage('bia')
  await returnKeptMeeting('bia')
  assert.equal(phase(), 'idle')

  openPage('ana')
  await returnKeptMeeting('ana')
  assert.equal(await shown()?.audioBlob?.text(), 'what Ana said')
  assert.equal(shown()?.title, 'January order')
  // On disk until it is saved or let go: closing the app now does not lose it.
  assert.equal(disk.size, 1)
  session.dismissMeetingRecovery()
  await flush()
  assert.equal(disk.size, 0)
})

test('put away again it is still one meeting, and a save takes it off the disk', async () => {
  await record('ana')
  await putMeetingAway()
  await returnKeptMeeting('ana')
  await putMeetingAway()
  assert.equal(disk.size, 1)
  await returnKeptMeeting('ana')
  offline = false
  await session.retrySaveMeetingRecovery()
  await flush()
  assert.equal(phase(), 'idle')
  assert.equal(disk.size, 0)
})

test('the same person on another server does not get it', async () => {
  await record('ana')
  await putMeetingAway()
  server = 'https://other.invalid'
  await returnKeptMeeting('ana')
  assert.equal(phase(), 'idle')
  assert.equal(disk.size, 1)
})

test('a meeting another window shows is left to it, and the next one is shown', async () => {
  await record('ana', 'First')
  await putMeetingAway()
  await record('ana', 'Second')
  await putMeetingAway()
  elsewhere.add(`mexerica-kept-meeting-${String(lastKey - 1)}`)
  await returnKeptMeeting('ana')
  assert.equal(shown()?.title, 'Second')
  assert.equal(disk.size, 2)
})

test('a meeting that cannot be put away stays in the page', async () => {
  await record('ana')
  diskFull = true
  await assert.rejects(putMeetingAway())
  assert.ok(await shown()?.audioBlob?.text())
})

test('with no meeting there is nothing to put away', async () => {
  await putMeetingAway()
  assert.equal(disk.size, 0)
})

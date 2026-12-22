import assert from 'node:assert/strict'
import { existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { before, beforeEach, mock, test } from 'node:test'

class AtlasHttpError extends Error {
  readonly status: number
  constructor(status: number) {
    super(`HTTP ${String(status)}`)
    this.status = status
  }
}

const HOUR = 3_600_000
const requests: unknown[][] = []
let userId = 'ana'
let userData = ''
let answer: () => unknown = () => ({})
let silence: typeof import('./notice-silence.ts')
let gate: typeof import('./notice-gate.ts')

before(async () => {
  userData = mkdtempSync(join(tmpdir(), 'notice-silence-'))

  mock.module('electron', {
    namedExports: {
      app: { getPath: () => userData },
      Notification: Object.assign(function FakeNotification() {}, { isSupported: () => true }),
    },
  })
  mock.module('../agent/http.ts', {
    namedExports: {
      AtlasHttpError,
      agentAccount: async () => ({ userId, api: 'https://server.example', token: 'signed-in' }),
      callJson: async (method: string, path: string, body?: unknown) => {
        requests.push([method, path, body])

        return answer()
      },
    },
  })
  gate = await import('./notice-gate.ts')
  silence = await import('./notice-silence.ts')
})
beforeEach(() => {
  requests.length = 0
  userId = 'ana'
})

const rings = () => gate.openNotice('finished', { title: 'Done' }) !== null
const offline = () => {
  throw new Error('fetch failed')
}

test('a choice goes to the server, and its answer decides here', async () => {
  const silencedUntil = new Date(Date.now() + HOUR).toISOString()

  answer = () => ({ version: 1, silencedUntil })
  assert.deepEqual(
    await silence.noticeSilence({ type: 'set', choice: 'one_hour', timeZone: 'UTC' }),
    { supported: true, silencedUntil },
  )
  assert.deepEqual(requests, [
    ['PUT', '/mexerica-silence', { choice: 'one_hour', timeZone: 'UTC' }],
  ])
  assert.equal(rings(), false)
})

test('without a connection the last answer holds, for its own account only', async () => {
  answer = () => ({ silencedUntil: 'manual' })
  await silence.refreshNoticeSilence()
  gate.setSilencedUntil(null)
  answer = offline
  await silence.refreshNoticeSilence()
  assert.equal(rings(), false)
  userId = 'bia'
  await silence.refreshNoticeSilence()
  assert.equal(rings(), true)
})

test('a failed save is reported and leaves what was in force', async () => {
  answer = () => ({ silencedUntil: 'manual' })
  await silence.refreshNoticeSilence()
  answer = offline
  await assert.rejects(silence.noticeSilence({ type: 'set', choice: 'off', timeZone: 'UTC' }))
  assert.equal(rings(), false)
})

test('an older server offers nothing and silences nothing', async () => {
  answer = () => {
    throw new AtlasHttpError(404)
  }
  assert.deepEqual(await silence.noticeSilence({ type: 'read' }), { supported: false })
  assert.equal(rings(), true)
})

test('an answer that is no silence reads as off', async () => {
  answer = () => ({ silencedUntil: 'soon' })
  assert.deepEqual(await silence.noticeSilence({ type: 'read' }), {
    supported: true,
    silencedUntil: null,
  })
})

test('leaving the account takes its silence off this computer', async () => {
  answer = () => ({ version: 1, silencedUntil: 'manual' })
  await silence.noticeSilence({ type: 'read' })
  assert.equal(rings(), false)
  silence.forgetNoticeSilence()
  assert.equal(rings(), true)
  assert.equal(existsSync(join(userData, 'notice-silence.json')), false)
})

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { AuthSession } from '../auth-session.ts'

import { createBootHandler } from './boot.ts'
import { status as probeStatus } from './me.ts'

import type { MeProbe, UserInfo } from '../auth-status.ts'
import type { AccountSummary } from './accounts.ts'
import type { Config } from './config.ts'

const USER: UserInfo = {
  id: 'u1',
  name: 'Bruce',
  email: 'bruce@example.com',
  username: 'bruce',
}

const ACCOUNTS: AccountSummary[] = [
  {
    key: 'u1@https://api.mexerica.app',
    api: 'https://api.mexerica.app',
    userInfo: USER,
    active: true,
  },
]

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })

  return { promise, resolve }
}

function flush(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve))
}

function harness(
  initialConfig: Config = { api: 'https://api.mexerica.app', token: 'tok-1', userInfo: USER },
) {
  let config = initialConfig
  let firstLaunchPending = true
  let probeCalls = 0
  let nextProbe: () => Promise<MeProbe> = () => Promise.resolve({ ok: true, user: USER })
  const updatedUsers: UserInfo[] = []
  const session = new AuthSession()

  session.start(config.api ?? 'https://api.mexerica.app')
  const meDeps = {
    session,
    readConfig: () => Promise.resolve(config),
    writeConfig: (cfg: Config) => {
      config = cfg

      return Promise.resolve()
    },
    commitIf: <T>(
      isCurrent: () => boolean,
      task: (save: (cfg: Config) => Promise<void>) => Promise<T>,
    ): Promise<T | null> =>
      isCurrent()
        ? task((cfg) => {
            config = cfg

            return Promise.resolve()
          })
        : Promise.resolve(null),
    probe: () => {
      probeCalls += 1

      return nextProbe()
    },
  }
  const boot = createBootHandler({
    readConfig: () => Promise.resolve(config),
    listAccounts: () => Promise.resolve(ACCOUNTS),
    status: () => probeStatus(meDeps),
    session,
    claimFirstLaunch: () => {
      const value = firstLaunchPending

      firstLaunchPending = false

      return value
    },
    onUserUpdated: (user) => updatedUsers.push(user),
  })

  return {
    boot,
    session,
    updatedUsers,
    config: () => config,
    probeCalls: () => probeCalls,
    setProbe: (fn: () => Promise<MeProbe>) => {
      nextProbe = fn
    },
  }
}

test('optimistic cached boot resolves immediately before /auth/me and sets session', async () => {
  const h = harness()
  const gate = deferred<MeProbe>()

  h.setProbe(() => gate.promise)
  const first = await h.boot()

  assert.deepEqual(first, {
    status: { loggedIn: true, user: USER, token: 'tok-1' },
    accounts: ACCOUNTS,
    cached: true,
    firstLaunch: true,
  })
  assert.equal(h.session.current(), 'tok-1')
  assert.equal(h.session.userId(), 'u1')

  const second = await h.boot()

  assert.equal(second.firstLaunch, false)
  assert.equal(h.probeCalls(), 1, 'concurrent multi-window boot deduplicates /auth/me')

  gate.resolve({ ok: true, user: USER })
  await flush()
  assert.deepEqual(h.updatedUsers, [])
})

test('background revalidation pushes updated user profile when fields change', async () => {
  const h = harness()
  const gate = deferred<MeProbe>()
  const updated: UserInfo = { ...USER, name: 'Bruce Wayne' }

  h.setProbe(() => gate.promise)
  const res = await h.boot()

  assert.equal(res.cached, true)
  gate.resolve({ ok: true, user: updated })
  await flush()
  assert.deepEqual(h.updatedUsers, [updated])
})

test('background 401 invalid clears config and ends session', async () => {
  const h = harness()
  const gate = deferred<MeProbe>()

  h.setProbe(() => gate.promise)
  await h.boot()
  gate.resolve({ ok: false, failure: 'invalid', status: 401 })
  await flush()

  assert.equal(h.session.current(), null)
  assert.equal(h.config().token, undefined)
})

test('background 403 refusal prevents optimistic reload loops', async () => {
  const h = harness()
  const gate = deferred<MeProbe>()

  h.setProbe(() => gate.promise)
  const optimistic = await h.boot()

  assert.equal(optimistic.cached, true)
  gate.resolve({ ok: false, failure: 'refused', status: 403 })
  await flush()

  assert.equal(h.session.current(), null)
  assert.equal(h.config().token, 'tok-1')

  h.setProbe(() => Promise.resolve({ ok: false, failure: 'refused', status: 403 }))
  const afterReload = await h.boot()

  assert.equal(afterReload.cached, false)
  assert.deepEqual(afterReload.status, { loggedIn: false })
})

test('background transient failure keeps cached session active', async () => {
  const h = harness()
  const gate = deferred<MeProbe>()

  h.setProbe(() => gate.promise)
  await h.boot()
  gate.resolve({ ok: false, failure: 'transient', status: 503 })
  await flush()

  assert.equal(h.session.current(), 'tok-1')
  assert.deepEqual(h.updatedUsers, [])
})

test('missing cached userInfo falls back to awaited status()', async () => {
  const h = harness({ api: 'https://api.mexerica.app', token: 'tok-1' })
  const res = await h.boot()

  assert.equal(res.cached, false)
  assert.equal(res.status.loggedIn, true)
  assert.equal(h.probeCalls(), 1)
})

test('logged-out config clears session and skips /auth/me probe', async () => {
  const h = harness({ api: 'https://api.mexerica.app' })
  const res = await h.boot()

  assert.equal(res.cached, false)
  assert.deepEqual(res.status, { loggedIn: false })
  assert.equal(h.session.current(), null)
  assert.equal(h.probeCalls(), 0)
})

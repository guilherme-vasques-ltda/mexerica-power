import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { digest, seal, unseal } from './seal'
import { ABSOLUTE_MS, IDLE_MS, KEEP_MS, createSessions } from './sessions'
import { createStore, StoreUnavailable } from './store'
import { limitedRedisUser, webKeys } from './test-support'

const SECRET = 'test-only-secret-'.repeat(3)
const TOKEN = 'nus_' + 'a'.repeat(43)

const REDIS_URL = process.env.TEST_REDIS_URL

describe.skipIf(!REDIS_URL)('the session in Redis', () => {
  let user: Awaited<ReturnType<typeof limitedRedisUser>>
  let store: ReturnType<typeof createStore>
  let api: ReturnType<typeof Bun.serve>
  let apiUrl: string
  let apiUp = true
  let ended: string[] = []
  let now = Date.now()
  const sessions = () => createSessions(store, apiUrl, () => now)

  beforeAll(async () => {
    user = await limitedRedisUser(REDIS_URL!, 'web-sessions-test')
    store = createStore(user.url, SECRET)
    api = Bun.serve({
      port: 0,
      fetch(request) {
        if (!apiUp) return new Response('down', { status: 503 })
        ended.push(
          `${request.method} ${new URL(request.url).pathname} ${request.headers.get('authorization')!}`,
        )

        return new Response(null, { status: 204 })
      },
    })
    apiUrl = `http://localhost:${String(api.port)}`
  })

  beforeEach(async () => {
    apiUp = true
    ended = []
    now = Date.now()
    const keys = await user.admin.keys('mexerica:web:*')

    if (keys.length) await user.admin.del(...keys)
  })

  afterAll(async () => {
    store.close()
    await api.stop(true)
    await user.close()
  })

  test('keeps neither the token nor the cookie’s number readable', async () => {
    const id = await sessions().start(TOKEN)
    const kept = JSON.stringify(await webKeys(user.admin))

    expect(await sessions().use(id)).toBe(TOKEN)
    expect(kept).not.toContain(TOKEN)
    expect(kept).not.toContain(id)
    expect(kept).toContain(`mexerica:web:session:${digest(id)}`)
  })

  test('opens only with the number, the secret and the key it was written under', () => {
    const sealed = seal('number', SECRET, 'here', { token: TOKEN })

    expect(unseal<{ token: string }>('number', SECRET, 'here', sealed)).toEqual({ token: TOKEN })
    expect(unseal('other', SECRET, 'here', sealed)).toBeNull()
    expect(unseal('number', `${SECRET}x`, 'here', sealed)).toBeNull()
    expect(unseal('number', SECRET, 'there', sealed)).toBeNull()
  })

  test('ends after 12 hours without use, here and in the API', async () => {
    const id = await sessions().start(TOKEN)

    now += IDLE_MS - 1000
    expect(await sessions().use(id)).toBe(TOKEN)
    now += IDLE_MS - 1000
    expect(await sessions().use(id)).toBe(TOKEN)
    now += IDLE_MS
    expect(await sessions().use(id)).toBeNull()
    expect(ended).toEqual([`DELETE /auth/sessions/current Bearer ${TOKEN}`])
    expect(await webKeys(user.admin)).toEqual({})
  })

  test('ends after 7 days however much it is used', async () => {
    const id = await sessions().start(TOKEN)

    for (let at = 0; at < ABSOLUTE_MS - IDLE_MS / 2; at += IDLE_MS / 2) {
      now += IDLE_MS / 2
      expect(await sessions().use(id)).toBe(TOKEN)
    }
    now += IDLE_MS / 2
    expect(await sessions().use(id)).toBeNull()
    expect(ended).toHaveLength(1)
  })

  test('still ends in the API a session whose cookie comes back on the 8th day', async () => {
    const id = await sessions().start(TOKEN)
    const left = await user.admin.pttl(`mexerica:web:session:${digest(id)}`)

    // The key outlives the session, or there would be no token left to end.
    expect(left).toBeGreaterThan(KEEP_MS - 60_000)
    expect(KEEP_MS).toBeGreaterThan(8 * 24 * 60 * 60_000)
    now += 8 * 24 * 60 * 60_000
    expect(await sessions().use(id)).toBeNull()
    expect(ended).toEqual([`DELETE /auth/sessions/current Bearer ${TOKEN}`])
  })

  test('writes the last use at most once a minute', async () => {
    const id = await sessions().start(TOKEN)
    const key = `mexerica:web:session:${digest(id)}`
    const first = await user.admin.get(key)

    now += 59_000
    await sessions().use(id)
    expect(await user.admin.get(key)).toBe(first)
    now += 2000
    await sessions().use(id)
    expect(await user.admin.get(key)).not.toBe(first)
  })

  test('never brings back a session removed while it was being used', async () => {
    const id = await sessions().start(TOKEN)
    const signedOutMeanwhile = {
      ...store,
      read: async <T>(...args: Parameters<typeof store.read>) => {
        const found = await store.read<T>(...args)

        await store.drop(...args)

        return found
      },
    }

    now += 61_000
    await createSessions(signedOutMeanwhile, apiUrl, () => now).use(id)
    expect(await user.admin.exists(`mexerica:web:session:${digest(id)}`)).toBe(0)
  })

  test('keeps the session when the token cannot be held for ending', async () => {
    const id = await sessions().start(TOKEN)

    await user.admin.call('ACL', 'SETUSER', 'web-sessions-test', '-hset')
    try {
      await expect(sessions().end(id)).rejects.toBeInstanceOf(StoreUnavailable)
    } finally {
      await user.admin.call('ACL', 'SETUSER', 'web-sessions-test', '+hset')
    }
    expect(await sessions().use(id)).toBe(TOKEN)
  })

  test('still holds the token when the session cannot be removed', async () => {
    const id = await sessions().start(TOKEN)

    await user.admin.call('ACL', 'SETUSER', 'web-sessions-test', '-del')
    try {
      await expect(sessions().end(id)).rejects.toBeInstanceOf(StoreUnavailable)
    } finally {
      await user.admin.call('ACL', 'SETUSER', 'web-sessions-test', '+del')
    }
    await sessions().retryPending()
    expect(ended).toEqual([`DELETE /auth/sessions/current Bearer ${TOKEN}`])
  })

  test('takes two sign-outs at the same moment', async () => {
    const id = await sessions().start(TOKEN)

    await Promise.all([sessions().end(id), sessions().end(id)])
    expect(ended.length).toBeGreaterThan(0)
    expect(await webKeys(user.admin)).toEqual({})
  })

  test('leaves the page at once with the API down, and ends it there later', async () => {
    const id = await sessions().start(TOKEN)

    apiUp = false
    await sessions().end(id)
    expect(await sessions().use(id)).toBeNull()
    expect(Object.keys(await webKeys(user.admin))).toEqual(['mexerica:web:pending'])
    expect(JSON.stringify(await webKeys(user.admin))).not.toContain(TOKEN)
    await sessions().retryPending()
    expect(ended).toEqual([])
    apiUp = true
    await sessions().retryPending()
    expect(ended).toEqual([`DELETE /auth/sessions/current Bearer ${TOKEN}`])
    expect(await webKeys(user.admin)).toEqual({})
  })

  test('cannot read other keys or run what it does not use', async () => {
    const limited = new (await import('ioredis')).default(user.url, { enableReadyCheck: false })

    await user.admin.set('other:key', 'x')
    for (const command of [
      ['GET', 'other:key'],
      ['SET', 'other:key', 'y'],
      ['KEYS', '*'],
      ['SCAN', '0'],
      ['CONFIG', 'GET', '*'],
      ['FLUSHALL'],
      ['PUBLISH', 'channel', 'x'],
    ]) {
      const [name, ...args] = command

      await expect(limited.call(name!, ...args)).rejects.toThrow('NOPERM')
    }
    limited.disconnect()
    await user.admin.del('other:key')
  })

  test('says it is unavailable instead of keeping the session itself', async () => {
    const away = createStore('redis://127.0.0.1:1', SECRET)
    const lost = createSessions(away, apiUrl)

    await expect(lost.start(TOKEN)).rejects.toBeInstanceOf(StoreUnavailable)
    await expect(lost.use('x'.repeat(43))).rejects.toBeInstanceOf(StoreUnavailable)
    away.close()
  })

  test('says it is unavailable when Redis refuses to write', async () => {
    const id = await sessions().start(TOKEN)

    await user.admin.call('ACL', 'SETUSER', 'web-sessions-test', '-set')
    try {
      await expect(sessions().start(TOKEN)).rejects.toBeInstanceOf(StoreUnavailable)
      now += 61_000
      await expect(sessions().use(id)).rejects.toBeInstanceOf(StoreUnavailable)
    } finally {
      await user.admin.call('ACL', 'SETUSER', 'web-sessions-test', '+set')
    }
  })
})

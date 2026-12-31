import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { digest, seal, unseal } from './seal'
import { ABSOLUTE_MS, IDLE_MS, createSessions } from './sessions'
import { createStore, StoreUnavailable } from './store'
import { limitedRedisUser, REDIS_URL, webKeys } from './test-support'

const SECRET = 'test-only-secret-'.repeat(3)
const TOKEN = 'nus_' + 'a'.repeat(43)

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
    user = await limitedRedisUser('web-sessions-test')
    store = createStore(user.url, SECRET)
    api = Bun.serve({
      port: 0,
      fetch(request) {
        if (!apiUp) return new Response('down', { status: 503 })
        ended.push(`${request.method} ${new URL(request.url).pathname} ${request.headers.get('authorization')!}`)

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

  test('is gone from Redis by itself after 7 days, use or not', async () => {
    const id = await sessions().start(TOKEN)
    const key = `mexerica:web:session:${digest(id)}`

    await sessions().use(id)
    const left = await user.admin.pttl(key)

    expect(left).toBeGreaterThan(ABSOLUTE_MS - 60_000)
    expect(left).toBeLessThanOrEqual(ABSOLUTE_MS)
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
      await expect(sessions().use(id)).rejects.toBeInstanceOf(StoreUnavailable)
    } finally {
      await user.admin.call('ACL', 'SETUSER', 'web-sessions-test', '+set')
    }
  })
})

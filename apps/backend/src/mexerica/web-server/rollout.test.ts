import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { startWeb } from './test-support'

import type { Web } from './test-support'

const TOKEN = `nus_${'R'.repeat(43)}`
const REDIS_URL = process.env.TEST_REDIS_URL

describe.skipIf(!REDIS_URL)('the API replaced while the page’s server is up', () => {
  let web: Web
  let cookie: string
  let port = 0
  let writes = 0

  const deploy = (version: number) =>
    Bun.serve({
      port,
      fetch: async (request) => {
        if (request.method === 'POST') writes++
        await request.arrayBuffer()

        return Response.json({ version, authorization: request.headers.has('authorization') })
      },
    })
  let api: ReturnType<typeof deploy>

  beforeAll(async () => {
    api = deploy(0)
    port = api.port!
    web = await startWeb(REDIS_URL!, 'web-rollout-test', {
      apiUrl: `http://127.0.0.1:${String(port)}`,
    })
    cookie = await web.signedIn(TOKEN)
  })
  afterAll(async () => {
    await web.close()
    await api.stop(true)
  })

  const read = () => fetch(`${web.origin}/api/auth/me`, { headers: web.headers(cookie) })
  const write = () =>
    fetch(`${web.origin}/api/teams/t1/file-transfers`, {
      method: 'POST',
      headers: web.headers(cookie, { 'content-type': 'application/json' }),
      body: '{}',
    })

  test('keeps the session through three replacements, and sends no write twice', async () => {
    for (let version = 1; version <= 3; version++) {
      await api.stop(true)
      const away = await read()

      expect(away.status).toBe(502)
      expect(away.headers.getSetCookie()).toEqual([])
      expect((await write()).status).toBe(502)
      api = deploy(version)

      expect(await (await read()).json()).toEqual({ version, authorization: true })
      expect((await write()).status).toBe(200)
      expect(writes).toBe(version)
    }
  })
})

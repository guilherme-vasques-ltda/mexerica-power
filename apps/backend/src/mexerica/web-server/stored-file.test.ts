import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { startWeb } from './test-support'

import type { Web } from './test-support'

const TOKEN = `nus_${'F'.repeat(43)}`
const SVG = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
const ROUTE = '/teams/t1/file-transfers/g1/download'
const REDIS_URL = process.env.TEST_REDIS_URL

describe.skipIf(!REDIS_URL)('a file of a conversation', () => {
  let web: Web
  let cookie: string
  let asked: (string | null)[] = []
  let fetched: Headers[] = []
  let refuse = false
  let detour = false
  let inside = 0
  const internal = Bun.serve({
    port: 0,
    fetch: () => {
      inside += 1

      return new Response('internal')
    },
  })
  const storage = Bun.serve({
    port: 0,
    fetch: (request) => {
      fetched.push(new Headers(request.headers))
      if (detour) return Response.redirect(`http://localhost:${String(internal.port)}/`, 302)

      return new Response(SVG, { headers: { 'content-type': 'image/svg+xml' } })
    },
  })

  beforeAll(async () => {
    web = await startWeb(REDIS_URL!, 'web-stored-file-test')
    cookie = await web.signedIn(TOKEN)
    web.answer((request) => {
      asked.push(request.headers.get('authorization'))
      if (refuse) return new Response(null, { status: 403 })

      return Response.json({
        files: [{ id: 'f1', downloadUrl: `http://localhost:${String(storage.port)}/object` }],
      })
    })
  })
  afterAll(async () => {
    await web.close()
    await storage.stop(true)
    await internal.stop(true)
  })
  beforeEach(() => {
    asked = []
    fetched = []
    refuse = false
    detour = false
    inside = 0
  })

  const read = (from: string, file = 'f1', held: string | undefined = cookie) =>
    fetch(`${web.origin}/api/web-file?from=${encodeURIComponent(from)}&file=${file}`, {
      headers: web.headers(held),
    })

  test('comes back as a file to save, whatever it is, and nothing of the person goes with it', async () => {
    const answer = await read(ROUTE)

    expect(await answer.text()).toBe(SVG)
    expect(answer.headers.get('content-type')).toBe('application/octet-stream')
    expect(answer.headers.get('content-disposition')).toBe('attachment')
    expect(answer.headers.get('content-security-policy')).toContain('sandbox')
    expect(answer.headers.get('x-content-type-options')).toBe('nosniff')
    expect(asked).toEqual([`Bearer ${TOKEN}`])
    expect(fetched[0]!.get('authorization')).toBeNull()
    expect(fetched[0]!.get('cookie')).toBeNull()
  })

  test.each([
    'http://169.254.169.254/latest/meta-data',
    '//evil.example.test/file',
    '/auth/me',
    '/teams/t1/file-transfers/g1',
    '/teams/t1/../../admin/teams/t1/file-transfers/g1/download',
    '/teams/t1%2f..%2f..%2fadmin/file-transfers/g1/download',
  ])('follows no other address (%s)', async (from) => {
    expect((await read(from)).status).toBe(404)
    expect(asked).toHaveLength(0)
    expect(fetched).toHaveLength(0)
  })

  test('reads nothing for a file the answer does not name, or that the API refuses', async () => {
    expect((await read(ROUTE, 'other')).status).toBe(404)
    refuse = true
    expect((await read(ROUTE)).status).toBe(403)
    expect(fetched).toHaveLength(0)
  })

  test('follows no redirect of the storage', async () => {
    detour = true
    const answer = await read(ROUTE)

    expect(answer.status).toBe(502)
    expect(await answer.text()).not.toContain('internal')
    expect(inside).toBe(0)
  })

  test('needs a session, and this page', async () => {
    expect((await read(ROUTE, 'f1', '')).status).toBe(401)
    const outside = await fetch(`${web.origin}/api/web-file?from=${ROUTE}&file=f1`, {
      headers: { cookie },
    })

    expect(outside.status).toBe(403)
    expect(asked).toHaveLength(0)
  })
})

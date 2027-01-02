import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { startWeb } from './test-support'

import type { Web } from './test-support'

const REDIS_URL = process.env.TEST_REDIS_URL
const TOKEN = `nus_${'Ab0_-'.repeat(9).slice(0, 43)}`
const BRIDGE = `/api/mexerica-bot-bridge/owner/${'a'.repeat(24)}`

describe.skipIf(!REDIS_URL)('a Bot’s key is made in the app, never in the page', () => {
  let web: Web
  let cookie: string
  let seen: string[] = []
  const post = (body: string) =>
    fetch(web.origin + BRIDGE, {
      method: 'POST',
      headers: web.headers(cookie, { 'content-type': 'application/json' }),
      body,
    })

  beforeAll(async () => {
    web = await startWeb(REDIS_URL!, 'web-app-only-test')
    cookie = await web.signedIn(TOKEN)
    web.answer(async (request) => {
      seen.push(await request.text())

      return Response.json({ credential: 'k'.repeat(43) })
    })
  })

  afterAll(() => web.close())

  test('the operations that make a key never reach the API', async () => {
    seen = []
    for (const body of [
      '{"kind":"invite","name":"Ana","account":"Ana"}',
      '{"kind":"enroll","id":"x","code":"y"}',
      '{"kind":"rotate","id":"x"}',
      '{"kind":"list","kind":"rotate","id":"x"}',
      '\uFEFF{"kind":"rotate","id":"x"}',
      '{"k\\u0069nd":"rot\\u0061te","id":"x"}',
    ]) {
      const answer = await post(body)

      expect(answer.status).toBe(403)
      expect(await answer.text()).not.toContain('k'.repeat(43))
    }
    expect((await post('{"kind":"rotate"')).status).toBe(400)
    expect(seen).toEqual([])
  })

  test('the others are passed on, byte for byte', async () => {
    seen = []
    const sent = ['{"kind":"list"}', '{ "kind": "ask", "text": "olá, João 🍊" }', 'null']

    for (const body of sent) expect((await post(body)).status).toBe(200)
    expect(seen).toEqual(sent)
  })
})

import { describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { HTTPException } from 'hono/http-exception'

import { errorHandler } from '@/lib/errors'
import { agentSessions } from '@/routes/agent-sessions'
import {
  dispatchConversationTeamApi,
  requireUserOrConversationAuth,
} from '@/routes/teams/conversation-auth'

import { limitRequestBody } from './request-body-limit'

import type { ConversationTeamAuthVariables } from '@/routes/teams/conversation-auth'

const MiB = 1024 * 1024
const json = (bytes: number) => JSON.stringify({ text: 'a'.repeat(bytes - 11) })

function fixture() {
  const app = new Hono()
  let reads = 0

  app.use('*', limitRequestBody)
  app.get('/health', (c) => c.text('ok'))
  app.post(
    '/protected',
    async (c, next) => {
      if (c.req.header('Authorization') !== 'fixture') return c.text('unauthorized', 401)
      await next()
    },
    async (c) => {
      const data = await c.req.json().catch(() => null)

      return c.json(data)
    },
  )
  const grafana = new Hono().all('/proxy/*', async (c) =>
    c.json({ size: (await c.req.arrayBuffer()).byteLength }),
  )

  app.route('/teams/:teamId/grafana-instances/:instanceId', grafana)
  app.post('/teams/:teamId/skills/object', bodyLimit({ maxSize: 2 * MiB }), async (c) => {
    const { file } = await c.req.parseBody()

    return c.json({ size: file instanceof File ? file.size : null })
  })
  app.post('/teams/:teamId/designs', bodyLimit({ maxSize: 20 * MiB }))
  app.on(
    ['POST', 'PATCH'],
    [
      '/json',
      '/teams/:teamId/designs',
      '/teams/:teamId/cloudflare-accounts/:accountId/r2/buckets/:bucketName/objects',
      '/teams/:teamId/cloudflare-accounts/:accountId/r2/buckets/:bucketName/objects/other',
    ],
    async (c) => {
      reads++
      const body = await c.req.json<{ text: string }>()

      return c.json({ size: body.text.length })
    },
  )
  app.post('/gitlab-app/webhook', async (c) => {
    if (c.req.header('X-Gitlab-Token') !== 'fixture') return c.text('unauthorized', 401)

    return c.text(await c.req.text())
  })
  app.post('/agent/chat', async (c) => {
    if (c.req.header('Authorization') !== 'fixture') return c.text('unauthorized', 401)
    const data = await c.req.json().catch(() => {
      throw new HTTPException(400, { message: 'Invalid JSON' })
    })

    return c.json(data)
  })

  return { app, reads: () => reads }
}

describe('limitRequestBody', () => {
  test.each(['/agent/chat', '/agent/review/chat'])(
    'lets %s carry a long conversation',
    async (path) => {
      const app = new Hono()

      app.use('*', limitRequestBody)
      app.post(path, async (c) => c.json({ size: (await c.req.text()).length }))
      const send = (bytes: number) =>
        app.request(path, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'content-length': String(bytes) },
          body: json(bytes),
        })

      expect(await (await send(5 * MiB)).json()).toEqual({ size: 5 * MiB })
      expect((await send(40 * MiB + 1)).status).toBe(413)
    },
  )

  test('accepts JSON at the default limit and rejects a larger body before parsing', async () => {
    const { app, reads } = fixture()
    const request = (bytes: number) =>
      app.request('/json', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'content-length': String(bytes) },
        body: json(bytes),
      })

    expect((await request(MiB)).status).toBe(200)
    const response = await request(MiB + 1)

    expect(response.status).toBe(413)
    expect(await response.json()).toEqual({
      error: { code: 'payload_too_large', message: 'Request body is too large' },
    })
    expect(reads()).toBe(1)
    expect((await app.request('/health')).status).toBe(200)
  })

  test('checks streamed bodies without trusting their media type', async () => {
    const { app, reads } = fixture()
    const encoder = new TextEncoder()
    const payload = json(MiB + 1)
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(payload.slice(0, MiB / 2)))
        controller.enqueue(encoder.encode(payload.slice(MiB / 2)))
        controller.close()
      },
    })
    const request = new Request('http://localhost/json', {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body,
    })

    expect((await app.fetch(request)).status).toBe(413)
    expect(reads()).toBe(1)
  })

  test('keeps default-limit reads behind auth and overrides a caught read error', async () => {
    const { app } = fixture()
    let pulls = 0
    const send = (headers: Record<string, string>) =>
      app.request('/protected', {
        method: 'POST',
        headers,
        body: new ReadableStream<Uint8Array>(
          {
            pull(controller) {
              pulls++
              controller.enqueue(new Uint8Array(MiB + 1))
              controller.close()
            },
          },
          { highWaterMark: 0 },
        ),
      })

    expect((await send({ 'content-length': String(MiB + 1) })).status).toBe(413)
    expect((await send({})).status).toBe(401)
    expect(pulls).toBe(0)

    const response = await send({
      Authorization: 'fixture',
      'transfer-encoding': 'chunked',
    })

    expect(response.status).toBe(413)
    expect(await response.json()).toMatchObject({ error: { code: 'payload_too_large' } })
    expect(pulls).toBe(1)
  })

  test('applies the Grafana allowance to the proxy regardless of method', async () => {
    const { app } = fixture()
    const path = '/teams/team/grafana-instances/instance/proxy/api/dashboards/import'
    const send = (method: string, bytes: number) => app.request(path, { method, body: json(bytes) })

    expect(await (await send('POST', 2 * MiB)).json()).toEqual({ size: 2 * MiB })
    expect((await send('DELETE', 2 * MiB + 1)).status).toBe(413)
    expect((await app.request('/health')).status).toBe(200)
  })

  test('limits session dispatch only when the authenticated dispatcher reads the body', async () => {
    const app = new Hono<{ Variables: ConversationTeamAuthVariables }>()
    let pulls = 0
    const forwarded = spyOn(agentSessions, 'fetch').mockImplementation(
      () => new Response(null, { status: 204 }),
    )

    app.onError(errorHandler)
    app.use('*', limitRequestBody)
    app.use(
      '/teams/:teamId/*',
      async (c, next) => {
        if (c.req.header('Authorization') !== 'fixture') {
          return requireUserOrConversationAuth(c, next)
        }
        c.set('conversationAgent', {
          userId: 'fixture-user',
          sessionId: 'fixture-session',
          conversationOwnerUserId: 'fixture-user',
        })
        await next()
      },
      dispatchConversationTeamApi,
    )
    const send = (path: string, bytes: Uint8Array, authorized = true) =>
      app.request(`/teams/team/${path}`, {
        method: 'POST',
        headers: authorized ? { Authorization: 'fixture' } : {},
        body: new ReadableStream<Uint8Array>(
          {
            pull(controller) {
              pulls++
              controller.enqueue(bytes)
              controller.close()
            },
          },
          { highWaterMark: 0 },
        ),
      })

    try {
      const tailscale = 'tailscale-clients/client/tailnet-sessions'
      const kuma = 'uptime-kuma-instances/instance/monitors'
      const oversized = new Uint8Array(MiB + 1)

      expect((await send(tailscale, oversized, false)).status).toBe(401)
      expect(pulls).toBe(0)
      for (const path of [tailscale, kuma]) {
        const response = await send(path, oversized)

        expect(response.status).toBe(413)
        expect(await response.json()).toMatchObject({ error: { code: 'payload_too_large' } })
      }
      expect(pulls).toBe(2)
      expect(forwarded).not.toHaveBeenCalled()

      expect((await send(kuma, new TextEncoder().encode('{"name":"monitor"}'))).status).toBe(204)
      expect(forwarded).toHaveBeenCalledTimes(1)
    } finally {
      forwarded.mockRestore()
    }
  })

  test('preserves larger KV writes and rejects declarations above the transport ceiling', async () => {
    const app = new Hono()
    let writes = 0
    const route = '/teams/:teamId/cloudflare-accounts/:accountId/kv/namespaces/:namespaceId/values'
    const path = '/teams/team/cloudflare-accounts/account/kv/namespaces/namespace/values'
    const value = '\u0001'.repeat(MiB / 2)
    const body = JSON.stringify({ key: 'key', value, expirationTtl: 60 })

    app.use('*', limitRequestBody)
    app.put(route, async (c) => {
      const input = await c.req.json<{ value: string }>()

      writes++

      return c.json({ length: input.value.length })
    })

    expect(body.length).toBeGreaterThan(MiB)
    const accepted = await app.request(path, { method: 'PUT', body })

    expect(accepted.status).toBe(200)
    expect(await accepted.json()).toEqual({ length: value.length })
    const refused = await app.request(path, {
      method: 'PUT',
      headers: { 'content-length': String(32 * MiB + 1) },
      body,
    })

    expect(refused.status).toBe(413)
    expect(writes).toBe(1)
  })

  test('keeps the existing design limit and scopes other exceptions to their method and path', async () => {
    const { app } = fixture()
    const design = await app.request('/teams/team/designs', {
      method: 'POST',
      body: json(12 * MiB),
    })

    expect(design.status).toBe(200)
    expect(await design.json()).toEqual({ size: 12 * MiB - 11 })
    expect(
      (await app.request('/teams/team/designs', { method: 'POST', body: json(20 * MiB + 1) }))
        .status,
    ).toBe(413)

    const r2 = '/teams/team/cloudflare-accounts/account/r2/buckets/bucket/objects'

    expect((await app.request(r2, { method: 'POST', body: json(2 * MiB) })).status).toBe(200)
    expect((await app.request(r2, { method: 'PATCH', body: json(2 * MiB) })).status).toBe(413)
    expect((await app.request(`${r2}/other`, { method: 'POST', body: json(2 * MiB) })).status).toBe(
      413,
    )
  })

  test('preserves a multipart upload limit without exempting other multipart paths', async () => {
    const { app } = fixture()
    const upload = (path: string, bytes: number) => {
      const form = new FormData()

      form.set('file', new Blob(['a'.repeat(bytes)]), 'sample.txt')

      return app.request(path, { method: 'POST', body: form })
    }
    const path = '/teams/team/skills/object'
    const response = await upload(path, MiB)

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ size: MiB })
    expect((await upload(path, 2 * MiB)).status).toBe(413)
    expect((await upload('/json', MiB)).status).toBe(413)
  })

  test('rejects unmatched requests and unauthorized GitLab webhooks without reading the body', async () => {
    const { app } = fixture()
    let pulls = 0
    const body = () =>
      new ReadableStream<Uint8Array>(
        {
          pull(controller) {
            pulls++
            controller.enqueue(new TextEncoder().encode(json(MiB + 1)))
            controller.close()
          },
        },
        { highWaterMark: 0 },
      )

    expect((await app.request('/unknown', { method: 'POST', body: body() })).status).toBe(404)
    expect(
      (
        await app.request('/unknown', {
          method: 'POST',
          headers: { 'content-length': String(MiB + 1) },
          body: body(),
        })
      ).status,
    ).toBe(404)
    expect(
      (await app.request('/gitlab-app/webhook', { method: 'POST', body: body() })).status,
    ).toBe(401)
    expect(pulls).toBe(0)
    expect(
      (
        await app.request('/gitlab-app/webhook', {
          method: 'POST',
          headers: { 'X-Gitlab-Token': 'fixture' },
          body: body(),
        })
      ).status,
    ).toBe(413)
    expect(pulls).toBe(1)

    const valid = await app.request('/gitlab-app/webhook', {
      method: 'POST',
      headers: { 'X-Gitlab-Token': 'fixture' },
      body: '{"text":"accepted"}',
    })

    expect(valid.status).toBe(200)
    expect(await valid.text()).toBe('{"text":"accepted"}')
  })

  test('defers the larger chat allowance until after authentication', async () => {
    const { app } = fixture()
    let pulls = 0
    const body = () =>
      new ReadableStream<Uint8Array>(
        {
          pull(controller) {
            pulls++
            controller.enqueue(new TextEncoder().encode('{"text":"accepted"}'))
            controller.close()
          },
        },
        { highWaterMark: 0 },
      )
    const send = (headers: Record<string, string>) =>
      app.request('/agent/chat', { method: 'POST', headers, body: body() })
    const declaredOverLimit = { 'content-length': String(40 * MiB + 1) }

    expect((await send({})).status).toBe(401)
    expect(pulls).toBe(0)

    const oversized = await send({ ...declaredOverLimit, Authorization: 'fixture' })

    expect(oversized.status).toBe(413)
    expect(pulls).toBe(0)
    expect(await oversized.json()).toMatchObject({ error: { code: 'payload_too_large' } })
    expect((await send({ Authorization: 'fixture' })).status).toBe(200)
    expect(pulls).toBe(1)
  })
})

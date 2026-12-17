// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { test, expect } from 'bun:test'
import { Hono } from 'hono'
import { skybergaFixtures } from '../../../../../packages/skyberga/src/fixtures.ts'
import { registerSkybergaRoutes, skybergaModules } from './wiring'
import { allowUnscopedCall } from './session-policy'

const owner = { userId: 'person', deviceId: 'mac', conversationId: 'chat' }
const grant = { ...owner, sessionId: 'session', generation: 1, mode: 'show' }
const ctx = { userId: 'person', teamId: 'team', sessionId: 'chat', turnKey: 'turn', locale: 'en' }
const path = '/teams/team/skyberga/decide'

function routes(on: boolean, login = true) {
  const app: Parameters<typeof registerSkybergaRoutes>[0] = new Hono()

  app.use('*', async (c, next) => {
    c.set('userId', 'person')
    c.set('teamId', 'team')
    if (login) c.set('sessionId', 'login')
    await next()
  })
  const scoped: typeof app = new Hono()

  registerSkybergaRoutes(
    scoped,
    () => on,
    async () => ({ owner, request: async () => ({ grant, cloudConsent: false }) }),
  )

  return app.route('/teams/:teamId', scoped)
}
test('disabled has no POST route or advertised handlers', async () => {
  expect((await routes(false).request(path, { method: 'POST' })).status).toBe(404)
  expect(skybergaModules(() => false)).toEqual([])
})
test('enabled team POST requires login, validates body and checks live desktop consent', async () => {
  const candidate = { id: 'c1', role: 'AXButton', label: 'Save', description: '', title: '' }
  const input = {
    grant,
    requestId: 'req',
    action: 'show',
    consent: true,
    floor: 'approval',
    role: 'AXButton',
    label: 'Save',
    candidates: [candidate, { ...candidate, id: 'c2' }],
  }

  expect((await routes(true, false).request(path, { method: 'POST' })).status).toBe(403)
  expect((await routes(true).request(path, { method: 'POST', body: '{}' })).status).toBe(400)
  const response = await routes(true).request(path, { method: 'POST', body: JSON.stringify(input) })

  expect(await response.json()).toEqual({ reason: 'consent_required' })
})
test('enabled handlers bind only a live device grant and stop on revocation', async () => {
  let revoked = false
  let runs = 0
  const module = await skybergaModules(
    () => true,
    async () => ({
      owner,
      request: async (op, fields) => {
        if (op === 'status') return revoked ? null : { grant }
        if (op === 'gate') return { kind: 'allowed' }
        if (op !== 'run') throw new Error('Unexpected Skyberga operation')
        runs++
        const intent = fields!.intent as { requestId: string }

        return {
          sessionId: grant.sessionId,
          generation: 1,
          requestId: intent.requestId,
          action: 'show',
          status: 'completed',
          verification: 'verified',
          uncertainExecution: false,
        }
      },
    }),
  )[0]!()
  const handlers = module.handlers(ctx)

  expect(Object.keys(handlers)).toEqual(['skyberga_show', 'skyberga_act', 'skyberga_browser'])
  const input = { action: 'show', args: {}, target: skybergaFixtures.observing.overlay }

  expect((await handlers.skyberga_show!(input)).structuredContent).toMatchObject({
    status: 'completed',
  })
  expect((await handlers.skyberga_show!({ ...input, grant })).isError).toBe(true)
  revoked = true
  expect((await handlers.skyberga_show!(input)).isError).toBe(true)
  expect(runs).toBe(1)
})
test('legacy including Full Access needs a positive unlocked answer only when enabled', async () => {
  let probes = 0
  const locked = async () => {
    probes++

    return true
  }

  expect(await allowUnscopedCall(false, locked)).toBe(true)
  expect(probes).toBe(0)
  expect(await allowUnscopedCall(true, locked)).toBe(false)
  expect(await allowUnscopedCall(true, async () => undefined)).toBe(false)
  expect(await allowUnscopedCall(true, async () => false)).toBe(true)
})

test('only an authenticated team can check the selected desktop before session startup', async () => {
  const app: Parameters<typeof registerSkybergaRoutes>[0] = new Hono()

  app.use('*', async (c, next) => {
    c.set('sessionId', 'login')
    c.set('userId', 'person')
    c.set('teamId', 'team')
    await next()
  })
  registerSkybergaRoutes(
    app,
    () => true,
    async (ctx, device) => {
      if (
        ctx.teamId !== 'team' ||
        ctx.userId !== 'person' ||
        ctx.sessionId !== 'chat' ||
        device !== 'mac'
      )
        return null

      return { owner, request: async (op) => (op === 'locked' ? false : null) }
    },
  )
  const url = '/skyberga/status?conversationId=chat&deviceId='
  const reply = await app.request(url + 'mac')

  expect(reply.status).toBe(200)
  expect(reply.headers.get('cache-control')).toBe('no-store')
  expect(await reply.json()).toMatchObject({ enabled: true })
  expect((await app.request(url + 'different')).status).toBe(403)
  expect((await routes(false).request('/teams/team' + url + 'mac')).status).toBe(404)
})

test('skyberga_ink negotiates v1.5 + flag, blocks secrets server-side and relays valid batches', async () => {
  let contractVersion = '1.4'
  let inkEnabled = false
  let relayed = 0
  const mod = await skybergaModules(
    () => true,
    async () => ({
      owner,
      request: async (op) => {
        if (op === 'status') return { grant, contractVersion, inkEnabled }
        if (op === 'ink') {
          relayed++

          return { ok: true, drawnIds: ['a1'], modelMessage: 'Ink updated (drawn=1 [a1]).' }
        }
        throw new Error(`Unexpected op ${op}`)
      },
    }),
    () => true,
  )[0]!()
  const handlers = mod.handlers(ctx)
  const valid = { ops: [{ op: 'label', id: 'a1', target: '#save', text: 'Click Save' }] }

  // Desktop on 1.4 refuses ink cleanly without relaying.
  expect(await handlers.skyberga_ink!(valid)).toMatchObject({ isError: true })
  expect(relayed).toBe(0)

  // Desktop on 1.5 with ink flag still off refuses ink cleanly.
  contractVersion = '1.5'
  expect(await handlers.skyberga_ink!(valid)).toMatchObject({ isError: true })
  expect(relayed).toBe(0)

  // Secret request is blocked before touching desktop even with v1.5 + inkEnabled.
  inkEnabled = true
  expect(
    await handlers.skyberga_ink!({
      ops: [{ op: 'card', target: '#1', text: 'Digite sua senha para entrar' }],
    }),
  ).toMatchObject({ isError: true })
  expect(relayed).toBe(0)

  // Valid v1.5 request relays cleanly and returns drawnIds.
  const ok = await handlers.skyberga_ink!(valid)

  expect(ok.isError).toBeFalsy()
  expect(relayed).toBe(1)
})

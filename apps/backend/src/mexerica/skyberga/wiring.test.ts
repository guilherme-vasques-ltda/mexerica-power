// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { test, expect, mock } from 'bun:test'
import { Hono } from 'hono'
import { config } from '@/config'
import { liveProvidersOf } from '@/config/mexerica-skyberga'
import { skybergaFixtures } from '../../../../../packages/skyberga/src/fixtures.ts'
import { registerSkybergaRoutes, skybergaModules } from './wiring'
import { allowUnscopedCall } from './session-policy'

const owner = { userId: 'person', deviceId: 'mac', conversationId: 'chat' }
const grant = { ...owner, sessionId: 'session', generation: 1, mode: 'show' }
const ctx = {
  userId: 'person',
  teamId: 'team',
  sessionId: 'chat',
  turnKey: 'turn',
  locale: 'en',
  turnOrigin: 'user',
  turnHuman: true,
} as const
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
test('the enabled panel does not authorize server-funded Jev', async () => {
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

  expect((await routes(true, false).request(path, { method: 'POST' })).status).toBe(404)
  expect((await routes(true).request(path, { method: 'POST', body: '{}' })).status).toBe(404)
  const response = await routes(true).request(path, { method: 'POST', body: JSON.stringify(input) })

  expect(response.status).toBe(404)
})
test('Live has its own server switch, separate from Bot calls', async () => {
  const previous = config.mexericaSkyberga.live
  const realtime = config.mexericaVoice.realtime
  const path = '/teams/team/skyberga/live/session'
  const request = { method: 'POST', body: '{}' }

  try {
    config.mexericaVoice.realtime = false
    config.mexericaSkyberga.live = true
    expect((await routes(true).request(path, request)).status).toBe(400)
    expect((await routes(true, false).request(path, request)).status).toBe(403)
    config.mexericaSkyberga.live = false
    expect((await routes(true).request(path, request)).status).toBe(404)
    expect(config.mexericaVoice.realtime).toBe(false)
  } finally {
    config.mexericaSkyberga.live = previous
    config.mexericaVoice.realtime = realtime
  }
})

test('clients without the optional Voice Vault capability retain the legacy local Live choices', async () => {
  const previous = {
    voiceVaultWebRTC: config.mexericaSkyberga.voiceVaultWebRTC,
    voice: config.mexericaVoice.enabled,
    redis: config.redis.enabled,
    live: config.mexericaSkyberga.live,
    providers: config.mexericaSkyberga.liveProviders,
  }

  config.mexericaSkyberga.voiceVaultWebRTC = false
  try {
    const ready: Parameters<typeof registerSkybergaRoutes>[0] = new Hono()

    ready.use('*', async (c, next) => {
      c.set('userId', 'person')
      c.set('teamId', 'team')
      c.set('sessionId', 'login')
      await next()
    })
    registerSkybergaRoutes(
      ready,
      () => true,
      async () => ({ owner, request: async () => false }),
    )
    const response = await ready.request('/skyberga/status?deviceId=mac&conversationId=chat')
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body).toMatchObject({ enabled: true, cloud: false, liveProviders: expect.any(Array) })
    expect(body).not.toHaveProperty('voiceVaultWebRTC')
    expect(
      (
        await ready.request('/skyberga/live/voice-vault/availability', {
          headers: { authorization: 'Bearer test-app-session' },
        })
      ).status,
    ).toBe(404)
    config.mexericaSkyberga.voiceVaultWebRTC = true
    config.mexericaVoice.enabled = true
    config.redis.enabled = true
    config.mexericaSkyberga.live = true
    config.mexericaSkyberga.liveProviders = ['openai_live']
    const enabled = await ready.request('/skyberga/status?deviceId=mac&conversationId=chat')

    expect(await enabled.json()).toMatchObject({
      voiceVaultWebRTC: 1,
      liveProviders: ['openai_live'],
    })
  } finally {
    config.mexericaSkyberga.voiceVaultWebRTC = previous.voiceVaultWebRTC
    config.mexericaVoice.enabled = previous.voice
    config.redis.enabled = previous.redis
    config.mexericaSkyberga.live = previous.live
    config.mexericaSkyberga.liveProviders = previous.providers
  }
})
test('enabled handlers bind only a live device grant and stop on revocation', async () => {
  let revoked = false
  let blocked = false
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
    async (context, turn) => {
      expect(context).toEqual(ctx)
      expect(turn).toBe(ctx.turnKey)
      if (blocked) throw new Error('fixture')
    },
  )[0]!()
  const handlers = module.handlers(ctx)

  expect(Object.keys(handlers)).toEqual([
    'skyberga_show',
    'skyberga_act',
    'skyberga_browser',
    'skyberga_steps',
    'skyberga_ink',
  ])
  // It opens a page and cannot read it back, so the Bot is not told of it.
  expect(module.definitions).toMatchObject([
    { name: 'skyberga_show' },
    { name: 'skyberga_act' },
    { name: 'skyberga_steps' },
    { name: 'skyberga_ink' },
  ])
  const input = { action: 'show', args: {}, target: skybergaFixtures.observing.overlay }

  expect((await handlers.skyberga_show!(input)).structuredContent).toMatchObject({
    status: 'completed',
  })
  expect((await handlers.skyberga_show!({ ...input, grant })).isError).toBe(true)
  blocked = true
  expect((await handlers.skyberga_show!(input)).isError).toBe(true)
  revoked = true
  expect((await handlers.skyberga_show!(input)).isError).toBe(true)
  expect(runs).toBe(1)
})

test.each([
  ['skyberga_show', '1.4', 'show', {}],
  ['skyberga_act', '1.5', 'click', { button: 'left' }],
] as const)('%s handles a current request on Desktop %s', async (name, version, action, args) => {
  const module = await skybergaModules(
    () => true,
    async () => ({
      owner,
      request: async (op, fields) => {
        if (op === 'status')
          return {
            grant: { ...grant, mode: action === 'show' ? 'show' : 'act' },
            contractVersion: version,
          }
        if (op === 'gate') return { kind: 'allowed' }
        if (op !== 'run') throw new Error('Unexpected Skyberga operation')

        return {
          sessionId: grant.sessionId,
          generation: grant.generation,
          requestId: (fields?.intent as { requestId: string }).requestId,
          action,
          status: 'completed',
          verification: 'verified',
          uncertainExecution: false,
        }
      },
    }),
    async () => {},
  )[0]!()
  const target = skybergaFixtures.observing.overlay

  expect(
    (await module.handlers(ctx)[name]!({ action, args, target })).structuredContent,
  ).toMatchObject({
    status: 'completed',
  })
})

test.each(['skyberga_show', 'skyberga_act', 'skyberga_browser', 'skyberga_ink'])(
  '%s checks the request context before opening the device',
  async (name) => {
    const open = mock(async () => null)
    const module = await skybergaModules(() => true, open)[0]!()
    const args = name === 'skyberga_ink' ? { frame: true } : {}

    for (const other of [
      { ...ctx, turnHuman: undefined },
      { ...ctx, turnHuman: false },
      { ...ctx, turnOrigin: undefined },
      { ...ctx, turnOrigin: 'trigger' as const },
      { ...ctx, turnKey: undefined },
    ]) {
      expect(await module.handlers(other)[name]!(args)).toEqual({
        isError: true,
        content: [{ type: 'text', text: 'policy_denied' }],
      })
      expect(open).not.toHaveBeenCalled()
    }
  },
)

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
  expect(await reply.json()).toMatchObject({
    enabled: true,
    liveProviders: ['gemini_live', 'openai_realtime', 'gemini_duplex', 'openai_live'],
  })
  expect((await app.request(url + 'different')).status).toBe(403)
  expect((await routes(false).request('/teams/team' + url + 'mac')).status).toBe(404)
})

test('skyberga_ink negotiates v1.5 + flag, blocks secrets server-side and relays valid batches', async () => {
  let contractVersion = '1.4'
  let inkEnabled = false
  let relayed = 0
  let request: string | undefined = 'Circle Save'
  let changed = false
  const ticket = { frameId: 'a'.repeat(32), windowId: 3, frameSize: { width: 320, height: 240 } }
  const mod = await skybergaModules(
    () => true,
    async () => ({
      owner,
      request: async (op) => {
        if (op === 'status') {
          if (changed) request = 'Do not draw'

          return { grant, contractVersion, inkEnabled }
        }
        if (op === 'ink-frame') return ticket
        if (op === 'ink') {
          relayed++

          return { ok: true, drawnIds: ['a1'], modelMessage: 'Ink updated (drawn=1 [a1]).' }
        }
        throw new Error(`Unexpected op ${op}`)
      },
    }),
    undefined,
    () => true,
    undefined,
    async () => request,
  )[0]!()
  const handlers = mod.handlers(ctx)
  const valid = { ...ticket, ops: [{ op: 'box', id: 'a1', x: 20, y: 20, w: 40, h: 20 }] }

  // Desktop on 1.4 refuses ink cleanly without relaying.
  expect(await handlers.skyberga_ink!(valid)).toMatchObject({ isError: true })
  expect(await handlers.skyberga_ink!({ frame: true })).toMatchObject({ isError: true })
  expect(relayed).toBe(0)

  // Desktop on 1.5 with ink flag still off refuses ink cleanly.
  contractVersion = '1.5'
  expect(await handlers.skyberga_ink!(valid)).toMatchObject({ isError: true })
  expect(relayed).toBe(0)

  // Secret request is blocked before touching desktop even with v1.5 + inkEnabled.
  inkEnabled = true
  expect(
    await mod.handlers({ ...ctx, turnOrigin: undefined }).skyberga_ink!({ frame: true }),
  ).toMatchObject({ isError: true })
  expect(
    await handlers.skyberga_ink!({
      ops: [{ op: 'card', target: '#1', text: 'Digite sua senha para entrar' }],
    }),
  ).toMatchObject({ isError: true })
  expect(
    await handlers.skyberga_ink!({
      ...ticket,
      ops: [...valid.ops, { op: 'label', x: 30, y: 35, text: 'Save' }],
    }),
  ).toMatchObject({ isError: true })
  request = 'Summarize this page\nCircle Save'
  expect(await handlers.skyberga_ink!(valid)).toMatchObject({ isError: true })
  request = undefined
  expect(await handlers.skyberga_ink!(valid)).toMatchObject({ isError: true })
  request = 'Circle Save'
  changed = true
  expect(await handlers.skyberga_ink!(valid)).toMatchObject({ isError: true })
  changed = false
  request = 'Circle Save'
  expect(relayed).toBe(0)

  // Valid v1.5 request relays cleanly and returns drawnIds.
  expect((await handlers.skyberga_ink!({ frame: true })).structuredContent).toEqual(ticket)
  expect(await handlers.skyberga_ink!({ ops: [{ op: 'clear' }] })).toMatchObject({ isError: true })
  const ok = await handlers.skyberga_ink!(valid)

  expect(ok.isError).toBeFalsy()
  expect(relayed).toBe(1)
})

test('an empty Live provider list offers all of them, and a list turns off the ones it leaves out', () => {
  expect(liveProvidersOf([])).toEqual([
    'gemini_live',
    'openai_realtime',
    'gemini_duplex',
    'openai_live',
  ])
  expect(liveProvidersOf(['openai_live', 'gemini_live'])).toEqual(['gemini_live', 'openai_live'])
  expect(liveProvidersOf(['gemini', 'openai'])).toEqual([])
})

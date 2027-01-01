// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterAll, expect, mock, spyOn, test } from 'bun:test'
import { Hono } from 'hono'

import { authSession } from '../../../desktop/electron/auth-session.ts'
import { fakeMac, fakeSession } from '../../../desktop/electron/main/mexerica/skyberga/fake-mac.ts'
import { resultDelivery } from '../../../desktop/electron/main/mexerica/skyberga/result-delivery.ts'
import { desktopRequest } from '../../../desktop/electron/main/mexerica/skyberga/session-link.ts'
import { isStepResult } from '../../../desktop/shared/mexerica/skyberga-result.ts'
import { config } from '../../src/config'
import { countNativeTools } from '../../src/mexerica/connector-usage/count'
import { autoStore } from '../../src/mexerica/plugins/auto-store'
import { mongoStore } from '../../src/mexerica/plugins/store'
import { guardProjectReads } from '../../src/mexerica/plugins/turn-guard'
import { registerSkybergaRoutes, skybergaModules } from '../../src/mexerica/skyberga/wiring'

import type { StepResult } from '../../../desktop/shared/mexerica/skyberga-result.ts'

const ctx = {
  userId: 'person',
  teamId: 'team',
  sessionId: 'chat',
  turnOrigin: 'user',
  turnKey: 'turn',
  turnHuman: true,
  callerTurnKey: 'turn',
  callerTurnOrigin: 'user',
  locale: 'en',
} as const
const conversation = {
  ...ctx,
  claudeCodePreviewContext: {
    activeTurnKey: ctx.turnKey,
    activeTurnOrigin: ctx.turnOrigin,
    activeTurnHuman: true,
    ownerRequestId: 'question',
  },
}
let canRead = true
let read = false
let tunnel: (body: Record<string, unknown>) => Promise<unknown>

mock.module('@/lib/claude-code-preview/preview-tools/local-exec', () => ({
  resolveAvailableLocalExecDevices: async () => [{ deviceId: 'mac', ownerUserId: ctx.userId }],
}))
mock.module('@/lib/agent/devices/store', () => ({ isActiveTeamMember: async () => canRead }))
mock.module('@/routes/agent/team-scope', () => ({
  assertConversationSendable: async () => conversation,
}))
mock.module('@/lib/agent/devices/local-runtime/instances', () => ({
  requestInstances: async (_owner: unknown, body: Record<string, unknown>) => ({
    skyberga: await tunnel(structuredClone(body)),
  }),
}))

config.localStack = false
config.mexericaSkyberga.enabled = true
config.byos.linear.encryptionKey = crypto.randomUUID()
spyOn(mongoStore, 'markRead').mockImplementation(async (scope, turn, chats) => {
  expect(scope).toEqual({ userId: ctx.userId, teamId: ctx.teamId })
  expect(turn).toBe(ctx.turnKey)
  expect(chats).toEqual([ctx.sessionId])
  read = true
})
spyOn(autoStore, 'markUntrusted').mockImplementation(async () => {})
const origin = 'https://app.test'
const checks: string[] = []
let unexpected = 0
let legacy = false

authSession.use(origin, crypto.randomUUID(), ctx.userId)
spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
  const url = new URL(String(input))

  if (
    url.origin !== origin ||
    url.pathname !== '/teams/team/skyberga/status' ||
    init?.method !== 'GET' ||
    init.body ||
    init.redirect !== 'error' ||
    init.cache !== 'no-store'
  ) {
    unexpected++
    throw new Error('Unexpected request')
  }
  checks.push(url.search)
  if (legacy) return Response.json({ enabled: true })

  return app.request(`/skyberga/status${url.search}`)
})

afterAll(() => {
  expect(unexpected).toBe(0)
  mock.restore()
})

const app: Parameters<typeof registerSkybergaRoutes>[0] = new Hono()

app.use('*', async (c, next) => {
  c.set('userId', ctx.userId)
  c.set('teamId', ctx.teamId)
  c.set('sessionId', 'login')
  await next()
})
registerSkybergaRoutes(app)
const draft = 'Private draft'
const plan = [
  { action: 'open_app', app: 'Messenger' },
  { action: 'type', role: 'AXTextField', label: 'Message', text: draft },
  { action: 'click', role: 'AXButton', label: 'Deliver', what: 'message', ends: 'send', to: 'Bia' },
  { action: 'open_app', app: 'Notes' },
  { action: 'type', role: 'AXTextArea', text: draft },
  { action: 'keys', keys: 'cmd+s', what: 'note', to: 'Notes' },
]

const cases = [
  'before',
  'steps',
  'steps-wait',
  'uncertain',
  'cancelled',
  'noNotice',
  'revoked',
  'legacy',
  'normal',
] as const

async function run(loss: (typeof cases)[number]) {
  read = false
  canRead = true
  legacy = loss === 'legacy'
  checks.length = 0
  const mac = fakeMac()
  const notes = mac.windows.Notes!
  const chat = mac.windows.Messenger!
  const send = chat.controls[1]!.press!

  chat.controls[1]!.press = (now) => {
    if (loss === 'uncertain') {
      now.sent.push('message')

      return
    }
    send(now)
    chat.controls.push({ role: 'AXStaticText', label: `Sent: ${draft}` })
  }
  notes.file = 0
  notes.key = () => {
    notes.file!++
  }
  const { controller, owner, steps, work, hold } = await fakeSession(mac, {
    holdMs: 100,
    bar: loss !== 'noNotice',
  })

  if (loss === 'cancelled') hold.subscribe((item) => item && hold.cancel(item.id))
  const binding = { ...owner, teamId: ctx.teamId }
  const host = { controller, current: () => true, active: () => binding }
  const seen: StepResult[] = []
  const frame = {
    url: 'app://./index.html',
    send(_name: string, value: unknown) {
      expect(isStepResult(value)).toBe(true)
      if (value) seen.push(value as StepResult)
    },
  }
  const source = { mainFrame: frame, isDestroyed: () => false }
  const delivery = resultDelivery(
    host,
    () => ({ url: frame.url, owner: () => owner, approvalFocused: () => false }),
    () => source as never,
  )
  const desktop = desktopRequest({
    runtime: { controller },
    binding: host.active,
    current: host.current,
    steps,
    showResult: delivery.show,
    cloudConsent: () => false,
  } as unknown as Parameters<typeof desktopRequest>[0])
  const calls: string[] = []
  let workId: unknown
  const resultReplies: unknown[] = []

  tunnel = async (body) => {
    calls.push(String(body.op))
    if (body.op === 'steps') {
      expect(read).toBe(true)
      expect(body.messageId).toBe('question')
      workId = body.work
      if (loss === 'before') throw new Error('No acknowledgement')
    }
    // The answer to the steps may already have it all: there is a later one to lose only with a
    // computer one version behind, which does not wait for them.
    const early = loss === 'normal' || loss === 'before' || loss === 'steps'
    const reply = await desktop(early ? body : { ...body, wait: undefined })

    if (body.op === 'steps-result') {
      expect(body.work).toBe(workId)
      expect(body.messageId).toBe('question')
      resultReplies.push(reply)
    }
    if (loss === 'revoked' && body.op === 'steps-wait') {
      canRead = false
      throw new Error('Unavailable')
    }
    if (body.op === loss || (loss !== 'normal' && body.op === 'steps-wait'))
      throw new Error('No acknowledgement')

    return structuredClone(reply)
  }
  const module = await skybergaModules(
    undefined,
    undefined,
    undefined,
    undefined,
    async () => {},
  )[0]!()
  const counted = countNativeTools([module], { enabled: () => true, record: async () => {} })
  const guarded = guardProjectReads(counted, ctx, {
    readInTurn: async () => read,
    sessionReadAt: async () => {},
  })
  const call = guarded[0]!.handlers(ctx).skyberga_steps!

  try {
    const answer = await call({ steps: plan })
    const original = [...calls]

    expect(answer.isError === true).toBe(loss !== 'normal')
    expect(read).toBe(true)
    for (const next of [{ work: workId }, { steps: [] }, { steps: plan }])
      expect((await call(next)).isError).toBe(true)
    expect(calls).toEqual(original)
    expect(calls.filter((op) => op === 'steps')).toHaveLength(1)
    if (loss === 'normal' || loss === 'revoked') {
      expect(seen).toEqual([])
      expect(resultReplies).toEqual([])
      expect(checks).toEqual([])

      return
    }
    expect(checks[0]).toBe('?conversationId=chat&deviceId=mac&resultFor=question')
    if (legacy) {
      await Bun.sleep(10)
      expect(seen).toEqual([])

      return
    }
    const until = performance.now() + 12_000

    while (!seen.length || seen.at(-1)?.status === 'running') {
      if (performance.now() > until) throw new Error('Missing result')
      await Bun.sleep(10)
    }
    expect(resultReplies).toEqual([true])
    expect(calls).toEqual(original)
    expect(JSON.stringify({ seen, answer })).not.toMatch(
      /Private draft|Notes|Bia|Deliver|AXText|cmd\+s/,
    )
    expect(answer.structuredContent).toBeUndefined()
    if (loss === 'before') {
      expect(seen[0]).toMatchObject({ status: 'unknown', lines: [] })
      expect(mac.acted).toEqual([])

      return
    }
    // The server asks again for the same work first, so the notice already has how it ended.
    if (loss === 'steps') expect(seen[0]!.status).not.toBe('running')
    const lines = seen.at(-1)!.lines

    expect(lines.map(({ action }) => action)).toEqual([
      'open',
      'type',
      'message',
      'open',
      'type',
      'note',
    ])
    if (loss === 'uncertain' || loss === 'cancelled' || loss === 'noNotice') {
      expect(lines.map(({ outcome }) => outcome)).toEqual([
        'changed',
        'changed',
        loss,
        'skipped',
        'skipped',
        'skipped',
      ])
      expect(mac.sent).toEqual(loss === 'uncertain' ? ['message'] : [])
      expect(notes.file).toBe(0)

      return
    }
    expect(lines.map(({ outcome }) => outcome)).toEqual([
      'changed',
      'changed',
      'sent',
      'changed',
      'changed',
      'saved',
    ])
    expect(mac.sent).toEqual([`message:${draft}`])
    expect(notes.file).toBe(1)
    expect(mac.acted).toHaveLength(6)
  } finally {
    delivery.dispose()
    await controller.shutdown()
    work.dispose()
  }
}

for (const loss of cases)
  test(`original guarded call, device and private result: ${loss}`, () => run(loss), 25_000)

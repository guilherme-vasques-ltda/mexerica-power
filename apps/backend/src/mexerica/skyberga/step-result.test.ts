// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { join } from 'node:path'

import { expect, test } from 'bun:test'
import { Hono } from 'hono'

import { resultMessage, mayShowResult } from './step-result'
import { handleSkybergaSteps } from './steps-tool'
import { registerSkybergaRoutes, skybergaModules } from './wiring'

const owner = { userId: 'person', conversationId: 'chat', deviceId: 'mac' }
const grant = { ...owner, sessionId: 'live', generation: 3, mode: 'act' } as const
const ctx = {
  userId: owner.userId,
  sessionId: owner.conversationId,
  teamId: 'team',
  locale: 'en',
  turnHuman: true,
  turnOrigin: 'user',
  turnKey: 'turn',
  callerTurnOrigin: 'user',
  callerTurnKey: 'turn',
} as const
const stamp = {
  activeTurnOrigin: 'user',
  activeTurnHuman: true,
  activeTurnKey: 'turn',
  ownerRequestId: 'question',
} as const
const chat = { ...ctx, claudeCodePreviewContext: stamp }

test('the guarded tool and desktop show a lost answer without repeating any steps', async () => {
  const run = Bun.spawn([process.execPath, 'test', 'scripts/skyberga/steps-result.test.ts'], {
    cwd: join(import.meta.dir, '../../..'),
    stdout: 'inherit',
    stderr: 'inherit',
  })

  expect(await run.exited).toBe(0)
}, 150_000)

test('only the signed-in owner’s message for this exact turn may carry a result', () => {
  expect(resultMessage(ctx, chat)).toBe('question')
  for (const change of [
    { callerTurnKey: undefined },
    { callerTurnKey: 'past' },
    { callerTurnOrigin: 'trigger' as const },
    { turnHuman: false },
    { conversationOwnerUserId: 'other' },
    { sessionId: 'other' },
    { teamId: 'other' },
    { userId: 'other' },
  ])
    expect(resultMessage({ ...ctx, ...change }, chat)).toBeUndefined()
  for (const change of [
    { activeTurnKey: 'new' },
    { activeTurnHuman: undefined },
    { activeTurnOrigin: 'trigger' as const },
    { ownerRequestId: undefined },
    { ownerRequestId: 'not an id' },
  ])
    expect(
      resultMessage(ctx, { ...chat, claudeCodePreviewContext: { ...stamp, ...change } }),
    ).toBeUndefined()
})

test('a current request or its stored user message is necessary, not just a conversation', async () => {
  const stored = { ...chat, claudeCodePreviewContext: undefined }
  const missing = async () => false

  expect(await mayShowResult(ctx, chat, 'question', missing)).toBe(true)
  expect(await mayShowResult(ctx, stored, 'question', missing)).toBe(false)
  expect(await mayShowResult(ctx, stored, 'question', async () => true)).toBe(true)
  for (const change of [
    { userId: 'other' },
    { sessionId: 'other' },
    { teamId: 'other' },
    { archivedAt: new Date() },
  ])
    expect(await mayShowResult(ctx, { ...chat, ...change }, 'question', async () => true)).toBe(
      false,
    )
})

test('the active request does not count as access to a different message in the same chat', async () => {
  const checked: string[] = []
  const allowed = await mayShowResult(ctx, chat, 'another-message', (_, messageId) => {
    checked.push(messageId)

    return Promise.resolve(messageId === stamp.ownerRequestId)
  })

  expect(allowed).toBe(false)
  expect(checked).toEqual(['another-message'])
})

const steps = [{ action: 'open_app', app: 'Notes' }]

async function rig(lose: string, version: unknown = 1) {
  const calls: { op: string; fields: Record<string, unknown> }[] = []
  let gone = false
  const module = await skybergaModules(
    () => true,
    async () => ({
      owner,
      async request(op, fields = {}) {
        if (op === 'status') return { grant, steps: true, recipients: true, stepResult: version }
        calls.push({ op, fields })
        if (op === 'steps-result') return true
        gone ||= op === lose
        if (gone) throw new Error('lost')

        return { status: op === 'steps' ? 'running' : 'done', steps: [] }
      },
    }),
    async () => {},
    undefined,
    async () => {},
  )[0]!()

  return { run: module.handlers(ctx).skyberga_steps!, calls }
}

/** Asking again for the same work counts once. */
const asked = (calls: { op: string }[]) => [...new Set(calls.map(({ op }) => op))]

for (const loss of ['steps', 'steps-wait']) {
  test(`lost ${loss}: one display notice for the original work and no new tool request`, async () => {
    const { run, calls } = await rig(loss)
    const reply = await run({ steps })

    expect(asked(calls)).toEqual(['steps', 'steps-wait', 'steps-result'])
    expect(calls.filter(({ op }) => op !== 'steps-wait')).toHaveLength(2)
    expect(calls[0]!.fields.stepResult).toBe(1)
    expect(calls.at(-1)!.fields).toEqual({ grant, turnId: 'turn', work: calls[0]!.fields.work })
    expect(reply.isError).toBe(true)
    expect(JSON.stringify(reply.content)).toContain('Never restart')
    expect(JSON.stringify(reply.content)).not.toContain('Ask only')
    expect(JSON.stringify(reply)).not.toContain('question')
  })
}

test('an older computer, lookup by id or empty read never requests a display', async () => {
  for (const version of [null, '1', true, 2]) {
    const { run, calls } = await rig('steps-wait', version)
    const answer = await run({ steps })

    expect(answer.structuredContent).toEqual({ status: 'unreachable', work: calls[0]!.fields.work })
    expect(calls[0]!.fields).not.toHaveProperty('stepResult')
    expect(asked(calls)).toEqual(['steps', 'steps-wait'])
    expect(calls.filter(({ op }) => op === 'steps')).toHaveLength(1)
  }
  for (const input of [{ work: 'other' }, { steps: [] }]) {
    const { run, calls } = await rig('steps-wait')

    await run(input)
    expect(calls.some(({ op }) => op === 'steps-result')).toBe(false)
  }
})

test('a normal answer and a request naming a target message issue no display notice', async () => {
  const { run, calls } = await rig('none')

  expect((await run({ steps, messageId: 'other' })).isError).toBe(true)
  expect(calls).toHaveLength(0)
  expect((await run({ steps })).structuredContent).toMatchObject({ status: 'done' })
  expect(calls.map(({ op }) => op)).toEqual(['steps', 'steps-wait'])
})

test('a long request arms its own notice before a later answer is lost after sending', async () => {
  const calls: { op: string; fields: Record<string, unknown> }[] = []
  const destination: string[] = []
  const late = Promise.withResolvers<unknown>()
  const notice = Promise.withResolvers<boolean>()
  let now = 1_000
  let original: unknown
  let polls = 0
  const request = async (op: string, fields: Record<string, unknown> = {}) => {
    calls.push({ op, fields })
    if (op === 'steps') {
      original = fields.work

      return { status: 'running', work: original, steps: [] }
    }
    if (op === 'steps-result') return notice.promise
    if (op !== 'steps-wait' || fields.work !== original) return null
    now += 40_000
    if (++polls === 1) return { status: 'running', work: original, steps: [] }
    destination.push('test message')

    return Promise.race([late.promise, Promise.reject(new Error('reply lost after delivery'))])
  }
  const run = (raw: Record<string, unknown>) =>
    handleSkybergaSteps({
      raw,
      ctx,
      enabled: () => true,
      resolveLink: async () => ({ grant, steps: true, stepResult: true, request }),
      mark: async () => {},
      now: () => now,
    })

  const first = await run({
    steps: [{ action: 'click', role: 'AXButton', label: 'Send', what: 'form', ends: 'send' }],
  })

  expect(first.structuredContent).toEqual({ status: 'running', work: original, steps: [] })
  notice.resolve(true)
  expect(calls.map(({ op }) => op)).toEqual(['steps', 'steps-wait', 'steps-result'])
  expect(calls[2]?.fields).toEqual({ grant, work: original, turnId: ctx.turnKey })
  expect(destination).toEqual([])
  expect((await run({ work: original })).isError).toBe(true)
  late.resolve({
    status: 'done',
    work: original,
    steps: [{ index: 0, status: 'done', sentItem: true }],
  })
  await late.promise

  expect(destination).toEqual(['test message'])
  expect(calls.map(({ op }) => op)).toEqual(['steps', 'steps-wait', 'steps-result', 'steps-wait'])
})

test('a long lookup with a work id supplied by the model cannot arm a notice', async () => {
  let now = 1_000
  const calls: string[] = []
  const work = 'another-work'
  const response = await handleSkybergaSteps({
    raw: { work },
    ctx,
    enabled: () => true,
    resolveLink: async () => ({
      grant,
      steps: true,
      stepResult: true,
      async request(op) {
        calls.push(op)
        now += 40_000

        return { status: 'running', work, steps: [] }
      },
    }),
    mark: async () => {},
    now: () => now,
  })

  expect(response.structuredContent).toMatchObject({ status: 'running' })
  expect(calls).toEqual(['steps-wait'])
})

test('the human status route confirms access without fetching a report or caching it', async () => {
  const app: Parameters<typeof registerSkybergaRoutes>[0] = new Hono()
  const seen: string[] = []

  app.use('*', async (c, next) => {
    c.set('userId', owner.userId)
    c.set('teamId', ctx.teamId)
    if (c.req.header('signed') === 'yes') c.set('sessionId', 'login')
    await next()
  })
  registerSkybergaRoutes(
    app,
    () => true,
    async () => ({
      owner,
      async request(op, fields) {
        seen.push(op)

        return op === 'result-access' && fields?.messageId === 'question'
      },
    }),
  )
  const path = '/skyberga/status?conversationId=chat&deviceId=mac&resultFor='
  const signed = { headers: { signed: 'yes' } }

  expect((await app.request(`${path}question`)).status).toBe(403)
  expect(seen).toHaveLength(0)
  expect((await app.request(`${path}other`, signed)).status).toBe(403)
  const reply = await app.request(`${path}question`, signed)

  expect(await reply.json()).toEqual({ stepResult: 1 })
  expect(reply.headers.get('cache-control')).toBe('no-store')
  expect(seen).toEqual(['result-access', 'result-access'])
})

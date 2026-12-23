// "I don't understand" on an approval card never decides it: the wait stays as it was.
import '@/routes/agent'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { randomBytes, randomUUID } from 'node:crypto'
import { Hono } from 'hono'

import { agentConversations } from '@/lib/agent/db/shared'
import {
  findPendingPreviewWait,
  previewToolCall,
  registerPreviewWait,
  resolvePreviewDecision,
  takePreviewDecision,
} from '@/lib/claude-code-preview/decision-waiter'
import { closeDb, connectDb } from '@/lib/db'
import { AppError, errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useFakeRuntimeRequests } from '@/lib/test/doubles/runtime-request-store'
import { agent } from '@/routes/agent/router'

import { CHECK_SYSTEM } from './prompt'
import { explainApproval } from './request'
import { APPROVAL_EXPLANATIONS_MAX } from './store'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { PreviewWait } from '@/lib/claude-code-preview/decision-waiter'
import type { ToollessDeps } from '../toolless-answer'

const TEAM = randomBytes(12).toString('hex')
const OWNER = randomBytes(12).toString('hex')
const TEAMMATE = randomBytes(12).toString('hex')
const READER = randomBytes(12).toString('hex')
let viewer = OWNER
let agentRun = false
let wait: PreviewWait

useFakeRuntimeRequests()
useIdentity({
  authenticateToken: async () => ({ user: { id: viewer }, ...(agentRun ? { agentRun } : {}) }),
  getTeamMembership: async () => ({ role: 'MEMBER' }) as never,
})

const app = new Hono().route('/agent', agent)

app.onError(errorHandler)

let asked = 0
let meanwhile: () => Promise<unknown> = async () => {}
const ai: Partial<ToollessDeps> = {
  completeViaGateway: async (_scope, system) => {
    if (system === CHECK_SYSTEM) return '{"matches":"yes","push":"none"}'
    asked++
    await meanwhile()

    return JSON.stringify({ what: 'It deletes.', otherwise: 'It stays.', example: 'Like a bin.' })
  },
  resolveRuntime: () => Promise.reject(new AppError(409, 'berga_runtime_required', 'x')),
}
const explain = (deps = ai) => explainApproval({ ...wait, teamId: TEAM, locale: 'en' }, deps)
const codeOf = (work: Promise<unknown>) =>
  work.then(
    () => 'ok',
    (error: unknown) => (error instanceof AppError ? error.code : 'other'),
  )
const post = (path = '/explain', body: unknown = {}, waitId = wait.waitId) =>
  app.request(
    `/agent/conversations/${wait.sessionId}/tool-approvals/${waitId}${path}?teamId=${TEAM}`,
    {
      method: 'POST',
      headers: { authorization: 'Bearer test-token', 'content-type': 'application/json' },
      body: JSON.stringify(body),
    },
  )
const card = async () =>
  (await agentConversations().findOne({ sessionId: wait.sessionId }))?.approvalCards?.[0]
const untouched = async () => {
  expect(await findPendingPreviewWait(wait)).toEqual(wait)
  expect(await takePreviewDecision(OWNER, wait.sessionId, wait.waitId)).toBeNull()
  expect((await card())?.status).toBe('waiting')
  expect((await card())?.decision).toBeUndefined()
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('an approval asked for in plain words', () => {
  beforeAll(connectDb)
  afterAll(async () => {
    await agentConversations().deleteMany({ teamId: TEAM })
    await closeDb()
  })
  beforeEach(async () => {
    viewer = OWNER
    agentRun = false
    asked = 0
    meanwhile = async () => {}
    const sessionId = randomUUID()

    await agentConversations().insertOne({
      sessionId,
      teamId: TEAM,
      userId: OWNER,
      title: 'Store Bot',
      firstMessage: 'Fixture',
      messageCount: 0,
      createdAt: new Date(),
      lastActiveAt: new Date(),
      generalAccess: 'view',
      participantIds: [TEAMMATE],
    } as AgentConversation)
    wait = await registerPreviewWait({
      userId: OWNER,
      sessionId,
      kind: 'agent-permission',
      ref: 'tool-1',
      toolCall: previewToolCall('rm -rf ~/Fotos', { command: 'rm -rf ~/Fotos' }),
      approvalCard: { toolName: 'bash', chatClosable: true },
      timeoutMs: 120_000,
    })
  })

  test('explains, and the card waits for the same answer', async () => {
    expect(await explain()).toEqual({ text: 'It deletes.\n\nIt stays.\n\nLike a bin.', more: true })
    await untouched()
    expect(JSON.stringify(await card())).not.toMatch(/deletes|Fotos/)

    const decided = await post('', { decision: 'reject', waitId: wait.waitId }, 'tool-1')

    expect(decided.status).toBe(200)
    expect((await takePreviewDecision(OWNER, wait.sessionId, wait.waitId))?.payload).toMatchObject({
      decision: 'rejected',
    })
  })

  test('two taps at once ask the AI once and decide nothing', async () => {
    const taps: Promise<string>[] = []

    // The AI is still writing when the other tap arrives.
    meanwhile = () => Promise.race(taps)
    taps.push(codeOf(explain()), codeOf(explain()))
    const codes = await Promise.all(taps)

    expect(codes).toContain('ok')
    expect(codes).toContain('approval_explain_unavailable')
    expect(asked).toBe(1)
    await untouched()
  })

  test('a card is explained up to three times, failures included', async () => {
    const broken = { ...ai, completeViaGateway: async () => 'not json' }

    expect(await codeOf(explain(broken))).toBe('approval_explain_failed')
    expect((await explain()).more).toBe(true)
    expect((await explain()).more).toBe(false)
    expect(await codeOf(explain())).toBe('approval_explain_unavailable')
    expect(asked).toBe(APPROVAL_EXPLANATIONS_MAX - 1)
    await untouched()
  })

  test('a decision that lands meanwhile is kept, and the explanation is dropped', async () => {
    meanwhile = () => resolvePreviewDecision({ ...wait, payload: { decision: 'rejected' } })

    expect(await codeOf(explain())).toBe('request_expired')
    expect((await takePreviewDecision(OWNER, wait.sessionId, wait.waitId))?.payload).toEqual({
      decision: 'rejected',
    })
    expect(await codeOf(explain())).toBe('request_expired')
    expect(asked).toBe(1)
  })

  test('the app hears why when no AI is connected, and the card still waits', async () => {
    const response = await post()

    expect(response.status).toBe(409)
    expect(JSON.stringify(await response.json())).toContain('approval_explain_no_model')
    await untouched()
  })

  test('only the person it waits for can ask', async () => {
    for (const other of [TEAMMATE, READER]) {
      viewer = other
      expect((await post()).status).toBe(403)
    }
    viewer = OWNER
    agentRun = true
    expect((await post()).status).toBe(403)
    expect((await card())?.explain).toBeUndefined()
    await untouched()
  })

  test('an unknown or ended request is not explained', async () => {
    expect((await post('/explain', {}, 'nuphos-unknown')).status).toBe(409)
    await resolvePreviewDecision({ ...wait, payload: { decision: 'approved' } })
    expect((await post()).status).toBe(409)
  })
})

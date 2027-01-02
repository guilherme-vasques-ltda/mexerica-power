// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import '@/routes/agent'

import { beforeEach, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import {
  awaitPreviewDecision,
  previewToolCall,
  registerPreviewWait,
  resetLocalPreviewWaits,
  resolvePreviewDecision,
} from '@/lib/claude-code-preview/decision-waiter'
import { useConversationComputer } from '@/lib/test/doubles/conversation-computer'
import { useRedis } from '@/lib/test/doubles/redis'
import { useFakeRuntimeRequests } from '@/lib/test/doubles/runtime-request-store'
import { useIdentity } from '@/lib/test/doubles/identity'
import { ERROR_COPY } from '@/mexerica/error-copy'

import { resolvePreviewWaitFromChat } from './chat-preview-resume'
import { agent } from './router'

import type { AgentConversation } from '@/lib/agent/db'
import type { AgentChatBody } from './types'

const TEAM = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const OWNER = '111111111111111111111111'
const TEAMMATE = '222222222222222222222222'
let viewer = OWNER
let redisEnabled = false
const receipts = new Map<string, string>()

const conversation = {
  sessionId: 'bot',
  userId: OWNER,
  teamId: TEAM,
  participantIds: [TEAMMATE],
} as AgentConversation

useIdentity({
  authenticateToken: async () => ({ user: { id: viewer } }),
  getTeamMembership: async () => ({ role: 'MEMBER' }) as never,
})
useFakeRuntimeRequests()
useRedis({
  redisEnabled: () => redisEnabled,
  withRedis: async (op) =>
    redisEnabled
      ? op({
          set: async (key: string, value: string) => {
            receipts.set(key, value)

            return 'OK'
          },
          get: async (key: string) => receipts.get(key) ?? null,
        } as never)
      : null,
})
useConversationComputer({ canReplyIn: async () => true })
useAgentDb({
  getConversationBySessionId: async (id) => (id === 'bot' ? conversation : null),
  getReadableConversation: async (id, _viewer, team) =>
    id === 'bot' && team === TEAM ? conversation : null,
})
const app = new Hono().route('/agent', agent)

app.onError(errorHandler)
beforeEach(() => {
  viewer = OWNER
  redisEnabled = false
  receipts.clear()
  resetLocalPreviewWaits()
  conversation.approvalCards = undefined
})

const approvalPath = (toolCallId: string, session = 'bot') =>
  `/agent/conversations/${session}/tool-approvals/${toolCallId}?teamId=${TEAM}`

function decide(body: unknown, session = 'bot', toolCallId = 'tool-1') {
  return app.request(approvalPath(toolCallId, session), {
    method: 'POST',
    headers: { authorization: 'Bearer test-token', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

function fetchSummary(toolCallId: string, method = 'GET') {
  return app.request(approvalPath(toolCallId), {
    method,
    headers: { authorization: 'Bearer test-token' },
  })
}

const agentPermission = (userId = OWNER) =>
  registerPreviewWait({
    userId,
    sessionId: 'bot',
    kind: 'agent-permission',
    ref: 'tool-1',
  })

test('the owner allows a waiting tool call', async () => {
  const wait = await agentPermission()
  const response = await decide({ decision: 'allow' })

  expect(response.status).toBe(200)
  expect(await awaitPreviewDecision(wait)).toMatchObject({
    decision: { payload: { decision: 'approved' } },
  })
})

test('a participant who is not the owner cannot decide', async () => {
  viewer = TEAMMATE

  expect((await decide({ decision: 'allow' })).status).toBe(403)
})

test('an unknown conversation or a malformed decision is refused', async () => {
  expect((await decide({ decision: 'allow' }, 'other')).status).toBe(404)
  for (const body of [{}, { decision: 'maybe' }, { decision: 'allow', extra: 1 }])
    expect((await decide(body)).status).toBe(400)
})

test('a request that waits for someone else, or has expired, says so', async () => {
  expect((await decide({ decision: 'reject' })).status).toBe(409)
  await agentPermission(TEAMMATE)
  expect((await decide({ decision: 'reject' })).status).toBe(403)
})

const summary = { tool: 'mac_type_text', pid: 43, characters: 2 } as const

function nativeWait(waitId = 'nuphos-native') {
  return registerPreviewWait({
    userId: OWNER,
    sessionId: 'bot',
    waitId,
    kind: 'authorization-rule',
    nativeCuaSummary: summary,
  })
}

test('only a GET by the pending decider enables approval, and the details disappear after use', async () => {
  redisEnabled = true
  const wait = await nativeWait()
  const allow = () => decide({ decision: 'allow' }, 'bot', wait.waitId)

  expect((await allow()).status).toBe(409)
  expect((await fetchSummary(wait.waitId, 'HEAD')).status).not.toBe(200)
  viewer = TEAMMATE
  expect((await fetchSummary(wait.waitId)).status).toBe(404)
  viewer = OWNER
  expect((await allow()).status).toBe(409)
  const response = await fetchSummary(wait.waitId)

  expect(response.status).toBe(200)
  expect(response.headers.get('Cache-Control')).toBe('no-store')
  expect(await response.json()).toEqual({ summary })
  expect([...receipts.values()]).toEqual(['1'])
  resetLocalPreviewWaits()
  expect((await allow()).status).toBe(200)
  expect((await fetchSummary(wait.waitId)).status).toBe(404)
})

test('a pending call without native details is read by its decider alone, and stays unread', async () => {
  redisEnabled = true
  const toolCall = { title: 'Can I see the screen?', input: { access: 'screen' } }
  const wait = await registerPreviewWait({
    userId: OWNER,
    sessionId: 'bot',
    waitId: 'nuphos-access',
    kind: 'authorization-rule',
    toolCall,
  })

  viewer = TEAMMATE
  expect((await fetchSummary(wait.waitId)).status).toBe(404)
  viewer = OWNER
  expect(await (await fetchSummary(wait.waitId)).json()).toEqual({ call: toolCall })
  expect(receipts.size).toBe(0)
  expect(await resolvePreviewDecision({ ...wait, payload: { decision: 'rejected' } })).toBe(true)
  expect((await fetchSummary(wait.waitId)).status).toBe(404)
})

test('the call of an agent’s own request is not told: its stream still shows it', async () => {
  const wait = await registerPreviewWait({
    userId: OWNER,
    sessionId: 'bot',
    kind: 'agent-permission',
    ref: 'tool-1',
    toolCall: { title: 'bash', input: { command: 'ls' } },
  })

  expect((await fetchSummary(wait.waitId)).status).toBe(404)
})

test('a request shown cut takes a yes only from Desktop, which offers none for it, and a no from any app', async () => {
  const written = { file_path: 'notes.md', content: 'x'.repeat(9_000) }
  const ask = (input: unknown) =>
    registerPreviewWait({
      userId: OWNER,
      sessionId: 'bot',
      kind: 'agent-permission',
      ref: 'tool-1',
      toolCall: previewToolCall('write', input),
    })
  const from = (client: string, decision: string, waitId: string, language = 'pt-BR') =>
    app.request(approvalPath('tool-1'), {
      method: 'POST',
      headers: {
        authorization: 'Bearer test-token',
        'content-type': 'application/json',
        'x-atlas-client': client,
        'accept-language': language,
      },
      body: JSON.stringify({ decision, waitId }),
    })

  for (const client of ['nuphos-ios/1.0', 'nuphos-android/1.0', 'mexerica-chrome-extension', '']) {
    const long = await ask(written)
    const refused = await from(client, 'allow', long.waitId)

    expect(refused.status).toBe(422)
    expect(await refused.json()).toMatchObject({
      error: { code: 'request_not_whole', message: ERROR_COPY.request_not_whole!['pt-BR'] },
    })
    expect((await from(client, 'reject', long.waitId)).status).toBe(200)
    const short = await ask({ command: 'ls' })

    expect((await from(client, 'allow', short.waitId)).status).toBe(200)
  }
  const long = await ask(written)

  expect((await from('nuphos-desktop/0.188.0', 'allow', long.waitId)).status).toBe(200)
})

test('an unread native approval can always be rejected', async () => {
  const wait = await nativeWait()

  expect((await decide({ decision: 'reject' }, 'bot', wait.waitId)).status).toBe(200)
  expect(await awaitPreviewDecision(wait)).toMatchObject({
    decision: { payload: { decision: 'rejected' } },
  })
})

test('a provider permission also requires the native summary before approval by its tool reference', async () => {
  const wait = await registerPreviewWait({
    userId: OWNER,
    sessionId: 'bot',
    kind: 'agent-permission',
    ref: 'tool-1',
    nativeCuaSummary: summary,
  })

  expect((await decide({ decision: 'allow' })).status).toBe(409)
  expect((await fetchSummary(`openab:${wait.waitId}`)).status).toBe(200)
  expect((await decide({ decision: 'allow' })).status).toBe(200)
})

test('mobile chat cannot approve a native wait without consulting that specific summary', async () => {
  const wait = await nativeWait()
  const otherWait = await nativeWait('nuphos-other')
  const body: AgentChatBody = {
    id: 'bot',
    messages: [
      {
        id: 'message',
        role: 'assistant',
        parts: [
          {
            type: 'dynamic-tool',
            toolName: 'local_cua',
            toolCallId: wait.waitId,
            state: 'approval-responded',
            input: { tool: 'mac_type_text', arguments: '[REDACTED]' },
            approval: { id: wait.waitId, approved: true },
          },
        ],
      },
    ],
    resumeReason: 'approval-decision',
  }
  const approveFromChat = () =>
    resolvePreviewWaitFromChat({
      userId: OWNER,
      sessionId: 'bot',
      streamId: 'mobile-chat',
      body,
    })

  expect((await fetchSummary(otherWait.waitId)).status).toBe(200)
  await expect(approveFromChat()).rejects.toMatchObject({ code: 'approval_summary_required' })
  expect((await fetchSummary(wait.waitId)).status).toBe(200)
  expect(await approveFromChat()).toMatchObject({ waitId: wait.waitId })
  expect(await resolvePreviewDecision({ ...wait, payload: { decision: 'approved' } })).toBe(false)
})

test('the same yes again is taken, after the computer forgot the request', async () => {
  const resolutionId = crypto.randomUUID()

  conversation.approvalCards = [
    {
      waitId: 'forgotten',
      toolCallId: 'tool-1',
      actorUserId: OWNER,
      toolName: 'Bash',
      askedAt: new Date(),
      status: 'waiting',
      chatClosable: true,
      yesAt: new Date(),
      resolutionId,
    },
  ]
  const same = { waitId: 'forgotten', resolutionId }

  expect((await decide({ ...same, decision: 'allow' })).status).toBe(200)
  for (const other of [{ decision: 'reject' }, { resolutionId: crypto.randomUUID() }])
    expect((await decide({ ...same, decision: 'allow', ...other })).status).not.toBe(200)
})

test('a request whose computer is away is told from the record, so the app can still allow it', async () => {
  const card = {
    waitId: 'away',
    toolCallId: 'tool-1',
    actorUserId: OWNER,
    toolName: 'Bash',
    askedAt: new Date(),
    status: 'waiting' as const,
    chatClosable: true,
    action: { title: 'bash', command: 'ls' },
  }

  conversation.approvalCards = [card]
  expect((await fetchSummary('away')).status).toBe(404)
  conversation.approvalCards = [{ ...card, call: 'mark' }]
  expect(await (await fetchSummary('away')).json()).toEqual({
    call: { title: 'bash', input: { command: 'ls' } },
  })
  viewer = TEAMMATE
  expect((await fetchSummary('away')).status).toBe(404)
})

test('retrying one recorded choice returns its receipt while the other request stays open', async () => {
  const first = await agentPermission()
  const second = await agentPermission()

  conversation.approvalCards = [first, second].map((wait) => ({
    waitId: wait.waitId,
    toolCallId: wait.ref!,
    actorUserId: OWNER,
    toolName: 'Bash',
    askedAt: new Date(wait.createdAt),
    status: 'waiting',
    chatClosable: true,
  }))
  const resolutionId = crypto.randomUUID()
  const reject = { waitId: second.waitId, decision: 'reject', resolutionId }

  expect((await decide(reject)).status).toBe(200)
  expect((await decide(reject)).status).toBe(200)
  expect((await decide({ ...reject, decision: 'allow' })).status).toBe(409)
  const outcome = await awaitPreviewDecision(second)

  expect(outcome).toMatchObject({ decision: { payload: { decision: 'rejected', resolutionId } } })
  const recorded = conversation.approvalCards[1]!

  Object.assign(recorded, { status: 'finished', resolutionId, decision: 'reject' })
  expect((await decide(reject)).status).toBe(200)
  expect((await decide({ decision: 'allow', waitId: first.waitId })).status).toBe(200)
  expect(await awaitPreviewDecision(first)).toMatchObject({
    decision: { payload: { decision: 'approved' } },
  })
})

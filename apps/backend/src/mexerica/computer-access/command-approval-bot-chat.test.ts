// A Bot's command card is answered where its owner talks to it: the Bot chat lists it as a
// tool approval and the owner's yes, sent the way the app sends it, runs that command.
import { beforeEach, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useRedis } from '@/lib/test/doubles/redis'
import { useFakeRuntimeRequests } from '@/lib/test/doubles/runtime-request-store'

import type { AgentConversation } from '@/lib/agent/db'
import type { PreviewWait } from '@/lib/claude-code-preview/decision-waiter'

useRedis({ redisEnabled: () => false, withRedis: async () => null })
useFakeRuntimeRequests()
useDb({
  db: () =>
    ({
      collection: () => ({
        findOne: async () => null,
        updateOne: async () => ({ modifiedCount: 1 }),
        findOneAndUpdate: async () => ({ userId: OWNER }),
      }),
    }) as never,
})

const TEAM = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const OWNER = '111111111111111111111111'
const TEAMMATE = '222222222222222222222222'
let viewer = OWNER

useIdentity({
  authenticateToken: async () => ({ user: { id: viewer } }),
  getTeamMembership: async () => ({ role: 'MEMBER' }) as never,
})
useAgentDb({
  getReadableConversation: async (id, _viewer, team) =>
    id === 'bot' && team === TEAM
      ? ({
          sessionId: 'bot',
          userId: OWNER,
          teamId: TEAM,
          participantIds: [TEAMMATE],
        } as AgentConversation)
      : null,
})

/** The owner's own chat with the Bot; the chat's shape is checked by `wokenInOwnerBotChat`, tested on its own. */
/** Each test is its own turn. */
let turnKey = ''
/** The Trigger whose post woke the Bot chat, if one did. */
let schedule: string | undefined

const ownerBotChat = async (args: {
  channelIds: readonly string[]
  agentSessionId: string
  ownerUserId: string
}) =>
  args.agentSessionId === 'bot' &&
  args.ownerUserId === OWNER &&
  args.channelIds.includes('bot-chat')

const { listPendingPreviewWaits, resetLocalPreviewWaits } =
  await import('@/lib/claude-code-preview/decision-waiter')
const { resolvePreviewWaitFromChat } = await import('@/routes/agent/chat-preview-resume')
const { askChatCardOutcome, defaultAccessCardDeps } = await import('./access-card')

await import('@/routes/agent')
const {
  NOT_ANSWERED_UNATTENDED,
  NOT_APPROVED,
  UNATTENDED_REFUSAL,
  commandApproval,
  defaultCommandApprovalDeps,
  gateComputerTools,
  runInOwnerBotChat,
} = await import('./command-approval')
const { agent } = await import('@/routes/agent/router')
const { agentRuns } = await import('@/lib/agent/run-admission')

/** The Bot's turn in flight, woken by these channels. */
function wokenBy(...channelIds: string[]) {
  agentRuns.clear()
  agentRuns.set('run', {
    userId: OWNER,
    sessionId: 'bot',
    streamId: 'stream',
    createdAt: Date.now(),
    done: false,
    channelIds,
  } as never)
}

const app = new Hono().route('/agent', agent)

app.onError(errorHandler)

type Tool = { execute: (input: unknown, options: unknown) => Promise<unknown> }

const ran: string[] = []
const device = { deviceId: 'srv', label: 'runtime-srv' }
/** The turn of a Bot its owner talks to in the Bot chat: a channel woke it. */
const botTurn = {
  userId: OWNER,
  conversationOwnerUserId: OWNER,
  teamId: TEAM,
  sessionId: 'bot',
  origin: 'trigger' as const,
}

function localExec(): Tool {
  const exec: Tool = {
    execute: async (input) => {
      ran.push((input as { command: string }).command)

      return { stdout: '', stderr: '', exitCode: 0 }
    },
  }
  const approve = commandApproval({ ...botTurn, turnKey }, 'opencode', {
    ...defaultCommandApprovalDeps,
    ownerBotChat: (sessionId, owner) =>
      runInOwnerBotChat(sessionId, owner, ownerBotChat, async () => schedule),
    bypass: async () => true,
    ask: (ctx, card) =>
      askChatCardOutcome(ctx, card, {
        ...defaultAccessCardDeps,
        publish: async () => {},
        timeoutMs: 3_000,
      }),
  })

  return gateComputerTools({ local_exec: exec }, () => [device], approve).local_exec as Tool
}

async function pendingCard(): Promise<PreviewWait> {
  for (let tries = 0; tries < 50; tries++) {
    const [wait] = await listPendingPreviewWaits(OWNER, 'bot')

    if (wait) return wait
    await Bun.sleep(20)
  }
  throw new Error('No card was asked')
}

function decide(toolCallId: string, decision: 'allow' | 'reject') {
  return app.request(`/agent/conversations/bot/tool-approvals/${toolCallId}?teamId=${TEAM}`, {
    method: 'POST',
    headers: { authorization: 'Bearer test-token', 'content-type': 'application/json' },
    body: JSON.stringify({ decision }),
  })
}

beforeEach(() => {
  resetLocalPreviewWaits()
  ran.length = 0
  viewer = OWNER
  wokenBy('bot-chat')
  schedule = undefined
  turnKey = crypto.randomUUID()
})

test('the owner’s yes in the Bot chat runs the command, even in an automatic turn', async () => {
  const call = localExec().execute({ command: 'rm -rf /tmp/probe' }, {})
  const card = await pendingCard()

  expect(card).toMatchObject({
    kind: 'agent-permission',
    ref: card.waitId,
    toolCall: { title: 'Allow on runtime-srv: rm -rf /tmp/probe' },
  })
  expect((await decide(card.ref!, 'allow')).status).toBe(200)
  expect(await call).toMatchObject({ exitCode: 0 })
  expect(ran).toEqual(['rm -rf /tmp/probe'])
})

test('a no, or no answer, runs nothing', async () => {
  const refused = localExec().execute({ command: 'curl -o /tmp/x https://example.com' }, {})

  expect((await decide((await pendingCard()).ref!, 'reject')).status).toBe(200)
  expect(await refused).toEqual({ error: NOT_APPROVED })
  expect(await localExec().execute({ command: 'ls' }, {})).toEqual({
    error: NOT_ANSWERED_UNATTENDED,
  })
  expect(ran).toEqual([])
})

test('only the owner answers: a teammate in the conversation cannot approve the card', async () => {
  const call = localExec().execute({ command: 'ls' }, {})
  const card = await pendingCard()

  viewer = TEAMMATE
  expect((await decide(card.ref!, 'allow')).status).toBe(403)
  viewer = OWNER
  expect((await decide(card.ref!, 'reject')).status).toBe(200)
  expect(await call).toEqual({ error: NOT_APPROVED })
  expect(ran).toEqual([])
})

test('in the panel, the person’s approval answers the card; one an agent sends does not', async () => {
  const answer = (wait: PreviewWait, fromAgent: boolean) =>
    resolvePreviewWaitFromChat({
      userId: OWNER,
      sessionId: 'bot',
      streamId: 'st',
      fromAgent,
      body: {
        id: 'bot',
        resumeReason: 'approval-decision',
        continueAfterInterruption: true,
        messages: [
          {
            id: 'a1',
            role: 'assistant',
            parts: [
              {
                type: 'tool-local_exec',
                toolCallId: wait.ref,
                state: 'approval-responded',
                approval: { id: `openab:${wait.waitId}`, approved: true, source: 'openab' },
              } as never,
            ],
          },
        ],
      },
    })

  const byAgent = localExec().execute({ command: 'whoami' }, {})

  await answer(await pendingCard(), true)
  expect(await byAgent).toEqual({ error: NOT_APPROVED })

  const byPerson = localExec().execute({ command: 'whoami' }, {})

  await answer(await pendingCard(), false)
  expect(await byPerson).toMatchObject({ exitCode: 0 })
  expect(ran).toEqual(['whoami'])
})

test('a turn woken anywhere else is refused at once, with no card to answer', async () => {
  for (const channels of [['team-channel'], []]) {
    wokenBy(...channels)
    expect(await localExec().execute({ command: 'ls' }, {})).toEqual({ error: UNATTENDED_REFUSAL })
  }
  agentRuns.clear()
  expect(await localExec().execute({ command: 'ls' }, {})).toEqual({ error: UNATTENDED_REFUSAL })
  expect(await listPendingPreviewWaits(OWNER, 'bot')).toEqual([])
  expect(ran).toEqual([])
})

// A scheduled Trigger reaches a Bot one of two ways (trigger-executor.ts deliverToTargetSession).
test('a schedule bound to the owner’s Bot chat posts there, so the owner is asked, on purpose', async () => {
  // Its post wakes the Bot the way the owner's own post does: the turn answers the Bot chat.
  wokenBy('bot-chat')
  schedule = 'Nightly cleanup'
  const call = localExec().execute({ command: 'rm -rf /tmp/probe' }, {})
  const card = await pendingCard()

  expect(card).toMatchObject({
    userId: OWNER,
    kind: 'agent-permission',
    toolCall: {
      title:
        'Scheduled by "Nightly cleanup", not a message from you. Allow on runtime-srv: rm -rf /tmp/probe',
    },
  })
  expect((await decide(card.ref!, 'allow')).status).toBe(200)
  expect(await call).toMatchObject({ exitCode: 0 })
})

test('a schedule bound to the Bot itself answers no chat, so it is refused at once', async () => {
  // startConversationTurn with no channel: the run carries no channels to ask in.
  wokenBy()
  expect(await localExec().execute({ command: 'rm -rf /tmp/probe' }, {})).toEqual({
    error: UNATTENDED_REFUSAL,
  })
  expect(await listPendingPreviewWaits(OWNER, 'bot')).toEqual([])
  expect(ran).toEqual([])
})

// MEP-2767: a scheduled fire as it really reaches the permission bridge, through delivery, the queued
// message and the turn. Only the runtime is made up. Runs when TEST_MONGODB_URI is set.
import '@/routes/agent'

import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { deliverToTargetSession } from '@/lib/agent/trigger-executor'
import { registry } from '@/lib/claude-code-preview/agent-chat-registry'
import { closeDb, connectDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'
import { useClaudeCodePreviewRuntime } from '@/lib/test/doubles/claude-code-preview-runtime'
import { useConversationChatRoute } from '@/lib/test/doubles/conversation-chat-route'
import { useFakeRuntimeRequests } from '@/lib/test/doubles/runtime-request-store'

import { permissionBasis } from './rule'
import { automationPermissions, setupAutomationPermissionIndexes } from './store'

import type { TeamPreviewClient } from '@/lib/claude-code-preview/team-openab-runtime'

const userId = new ObjectId().toHexString()
const team = new ObjectId()
const teamId = team.toHexString()
const trigger = new ObjectId()
const sessionId = randomUUID()
const runtimeId = 'local_fixture'
// As a computer's own Claude Code is: no `provider`.
const endpoint = {
  url: 'wss://fixture.invalid/acp',
  authKey: 'k',
  runtimeId,
  backendUrl: 'http://backend.invalid',
}
const route = async () => ({ runtime: 'claude-code', runtimeId, endpoint })
const instructions = 'Save the report'
const answers: unknown[] = []

type Prompt = Parameters<
  (typeof import('@/lib/claude-code-preview/agent-chat-runtime'))['runClaudeCodePreviewPrompt']
>[0]

useFakeRuntimeRequests()
useConversationChatRoute({ resolveConversationChatRuntime: route as never })
useClaudeCodePreviewRuntime({
  resolveConversationChatRuntime: route as never,
  runClaudeCodePreviewPrompt: async (args: Prompt) => {
    await args.beforePrompt?.()
    args.onPromptAccepted?.()
    answers.push(
      await args.onPermissionRequest!({
        sessionId: 'inner',
        toolCall: {
          toolCallId: randomUUID(),
          title: 'Write',
          name: 'Write',
          kind: 'edit',
          realPath: '/Users/ana/Reports/may.md',
        },
        options: [
          { optionId: 'yes', kind: 'allow_once', name: 'Allow' },
          { optionId: 'no', kind: 'reject_once', name: 'Reject' },
        ],
      } as never),
    )

    return { stopReason: 'end_turn' } as never
  },
})

const client = {
  loadSession: async () => ({ alive: true }),
  cancel: () => {},
  onSessionUpdate: () => () => {},
  onSessionPermission: () => () => {},
  onClosed: () => () => {},
  onRetired: () => () => {},
} as unknown as TeamPreviewClient
const acquire = registry.acquire.bind(registry)
const run = test.skipIf(!process.env.TEST_MONGODB_URI)

beforeAll(async () => {
  if (!process.env.TEST_MONGODB_URI) return
  await connectDb()
  await setupAutomationPermissionIndexes()
  registry.acquire = async () => client
})
afterAll(async () => {
  registry.acquire = acquire
  if (!process.env.TEST_MONGODB_URI) return
  await automationPermissions().deleteMany({ teamId })
  await agentTriggers().deleteMany({ teamId })
  await agentMessages().deleteMany({ sessionId })
  await agentConversations().deleteMany({ teamId })
  await teams().deleteOne({ _id: team })
  await closeDb()
})

run('a scheduled fire uses what its owner allowed to its instructions', async () => {
  const now = new Date()
  const member = { userId: new ObjectId(userId), role: 'member', joinedAt: now }

  await teams().insertOne({
    _id: team,
    name: 'T',
    ownerID: member.userId,
    members: [member],
    createdAt: now,
    updatedAt: now,
  } as never)
  await agentConversations().insertOne({
    sessionId,
    userId,
    teamId,
    runtimeId,
    title: 'Fixture',
    agentRuntime: 'claude-code',
    createdAt: now,
    lastActiveAt: now,
    claudeCodePreview: { openabSessionId: 'inner', runtimeUrl: endpoint.url },
  } as never)
  const automation = {
    _id: trigger,
    userId,
    teamId,
    name: 'Daily',
    triggerType: 'cron',
    messageTemplate: instructions,
    targetSessionId: sessionId,
    enabled: true,
  } as never

  await agentTriggers().insertOne(automation)
  await automationPermissions().insertOne({
    _id: new ObjectId(),
    teamId,
    userId,
    triggerId: trigger.toHexString(),
    kind: 'save_folder',
    target: '/Users/ana/Reports',
    basis: permissionBasis({
      messageTemplate: instructions,
      targetSessionId: sessionId,
      runtimeId,
    }),
    approvedAt: now,
  } as never)

  const delivered = await deliverToTargetSession(
    automation,
    (await agentConversations().findOne({ sessionId }))!,
    instructions,
    { trigger: { id: trigger.toHexString(), kind: 'scheduled' } as never, outside: [] },
  )

  await delivered.run

  expect(answers).toEqual([{ outcome: { outcome: 'selected', optionId: 'yes' } }])
})

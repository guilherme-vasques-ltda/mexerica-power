// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'

import * as admission from '@/lib/agent/run-admission'
import * as links from '@/lib/agent/session-thread-resources'
import * as identity from '@/lib/identity'
import * as lark from '@/lib/lark/agent-bot'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useRedis } from '@/lib/test/doubles/redis'
import * as settings from '@/mexerica/memory-control/settings'

import { promptMeta } from './openab-acp-session'
import { isDirectTaskTurn, privateTaskForTurn, projectGrantForTurn } from './private-task'

import type { TeamSession } from './team-openab-runtime'
import type { AgentConversation } from '@/lib/agent/db'
import type { PreviewChatTurnArgs } from '@/routes/agent/chat-preview-run'

const turn = {
  userId: 'owner',
  sessionId: 'task',
  streamId: 'stream',
  teamId: 'team',
  turnKey: 'key',
}
const metadata = {
  version: 1,
  sender: { type: 'user', id: turn.userId, displayName: 'Owner' },
  source: 'nuphos',
  sentAt: new Date().toISOString(),
}
const endpoint = {
  runtimeId: 'desktop',
  local: { userId: turn.userId, deviceId: 'mac' },
  url: 'wss://local.invalid',
  authKey: 'transport',
}
const message = {
  id: 'm',
  role: 'user' as const,
  parts: [{ type: 'text' as const, text: 'Which tests?' }],
  metadata,
}
const args = {
  ...turn,
  actorUserId: turn.userId,
  run: { streamId: turn.streamId },
  origin: 'user',
  signedIn: true,
  humanTurn: true,
  endpoint,
  messages: [message],
  queued: { id: message.id, source: 'app' },
  direct: true,
} as unknown as PreviewChatTurnArgs
const runtime = { workingDirectory: '/work' }
const session = {
  ...turn,
  endpoint,
  conversationId: turn.sessionId,
  runtime,
  openabSessionId: 'inner',
} as unknown as TeamSession
const workspace = { kind: 'folder' as const, path: '/work', runtimeId: endpoint.runtimeId }
let task: AgentConversation
const spies: { mockRestore(): void }[] = []

useAgentDb({ getConversationBySessionId: async () => task })
useRedis({ redisEnabled: () => false })
beforeEach(() => {
  task = {
    userId: turn.userId,
    teamId: turn.teamId,
    sessionId: turn.sessionId,
    metadata: { source: 'app' },
    generalAccess: 'none',
    runtimeId: endpoint.runtimeId,
    workspace,
    claudeCodePreview: { openabSessionId: 'inner', runtimeUrl: endpoint.url },
    claudeCodePreviewContext: { activeTurnKey: turn.turnKey, activeTurnOrigin: 'user' },
  } as AgentConversation
  spies.push(
    spyOn(settings, 'memoryAllowed').mockResolvedValue(true),
    spyOn(identity, 'getTeamMembership').mockResolvedValue({ role: 'EDITOR' } as never),
    spyOn(lark, 'getLarkAgentThreadBySessionId').mockResolvedValue(null),
    spyOn(links, 'sessionThreadResources').mockResolvedValue(new Map()),
    spyOn(admission, 'activeRunForSession').mockResolvedValue({
      actorUserId: turn.userId,
      streamId: turn.streamId,
      channelIds: [],
      startedAt: '',
    }),
  )
})
afterEach(() => {
  for (const spy of spies.splice(0).reverse()) spy.mockRestore()
})

test('only an authenticated owner sending a single new app message qualifies', () => {
  const eligible = (patch: Partial<PreviewChatTurnArgs>) =>
    isDirectTaskTurn({ ...args, ...patch }, 0)

  expect(eligible({})).toBe(true)
  expect(eligible({ queued: undefined, direct: undefined })).toBe(true)
  expect(isDirectTaskTurn(args, 1)).toBe(false)
  for (const patch of [
    { humanTurn: false },
    { signedIn: undefined },
    { direct: false },
    { actorUserId: 'other' },
    { resume: {} },
    { channelTurn: true },
    { scheduledTriggerId: 'id' },
    { decisionReplyTo: 'card' },
    { messages: [message, message] },
    { messages: [] },
  ])
    expect(eligible(patch)).toBe(false)
  expect(eligible({ origin: 'trigger' })).toBe(false)
  for (const author of [
    undefined,
    { ...metadata, source: 'slack' },
    { ...metadata, cliTokenId: 'token' },
    { ...metadata, sender: { ...metadata.sender, id: 'other' } },
    { ...metadata, sender: { ...metadata.sender, type: 'agent', onBehalfOf: { id: 'owner' } } },
  ])
    expect(eligible({ messages: [{ ...message, metadata: author }] })).toBe(false)
})

test('grant is a transient outer ACP hint, never a session setting or a user text change', async () => {
  const permit = projectGrantForTurn(args, turn.turnKey, 0)
  const grant = await permit!(session)

  expect(grant).toEqual({
    sessionId: 'task',
    teamId: 'team',
    userId: 'owner',
    typedLength: 12,
    expiresAt: expect.any(Number),
  })
  expect(grant!.expiresAt).toBeGreaterThan(Date.now())
  const meta = promptMeta(true, { mcpServers: [], runtime, projectMemory: grant })

  expect(meta._meta).toMatchObject({
    'ai.mexerica/projectMemory': grant,
    'dev.openab/sessionMeta': { 'dev.openab/workingDir': '/work' },
  })
  expect(JSON.stringify(meta._meta)).toContain('"ai.mexerica/projectMemory"')
  expect(JSON.stringify(promptMeta(true, { mcpServers: [], runtime }))).not.toContain(
    'projectMemory',
  )
})

test('owner only, current app turn, no inherited or shared audiences', async () => {
  const original = task
  const deny: Partial<AgentConversation>[] = [
    { userId: 'other' },
    { teamId: 'other' },
    { sessionId: 'other' },
    { parentSessionId: 'parent' },
    { originChannelIds: ['group'] },
    { generalAccess: 'view' },
    { generalAccess: undefined },
    { participantIds: ['other'] },
    { kind: 'channel' },
    { external: 'slack' },
    { avatar: 'bot' },
    { webhookId: 'provider' },
    { archivedAt: new Date() },
    { metadata: { source: 'agent.trigger' } },
    { metadata: { source: 'agent.berga' } },
    { metadata: undefined },
    { claudeCodePreviewContext: { activeTurnKey: 'old', activeTurnOrigin: 'user' } },
    { claudeCodePreviewContext: { activeTurnKey: turn.turnKey, activeTurnOrigin: 'trigger' } },
  ]

  for (const patch of deny) {
    task = { ...original, ...patch }
    expect(await privateTaskForTurn(turn)).toBeUndefined()
  }
})

test('runtime, attached folder, inner session and current turn must still match at delivery', async () => {
  const permit = projectGrantForTurn(args, turn.turnKey, 0)!

  expect(
    projectGrantForTurn({ ...args, endpoint: { ...endpoint, local: undefined } }, turn.turnKey, 0),
  ).toBeUndefined()
  expect(await permit({ ...session, runtime: {} })).toBeUndefined()
  expect(await permit({ ...session, openabSessionId: 'detached' })).toBeUndefined()
  expect(
    await permit({ ...session, endpoint: { ...endpoint, runtimeId: 'other' } }),
  ).toBeUndefined()
  task.workspace = { ...workspace, path: '/other' }
  expect(await permit(session)).toBeUndefined()
  task.workspace = { ...workspace, runtimeId: 'other' }
  expect(await permit(session)).toBeUndefined()
  task.workspace = workspace
  task.participantIds = ['late']
  expect(await permit(session)).toBeUndefined()
})

test('active run and channels are rechecked', async () => {
  expect(await privateTaskForTurn({ ...turn, streamId: 'stale' })).toBeUndefined()
  const run = { streamId: turn.streamId, startedAt: '', actorUserId: turn.userId, channelIds: [] }

  spyOn(admission, 'activeRunForSession')
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce({ ...run, actorUserId: 'other' })
    .mockResolvedValueOnce({ ...run, channelIds: ['group'] })
    .mockRejectedValueOnce(new Error('unavailable'))
  for (let i = 0; i < 4; i++) expect(await privateTaskForTurn(turn)).toBeUndefined()
})

test('lost membership and external mirrors disable retrieval even on a private app task', async () => {
  spyOn(identity, 'getTeamMembership').mockResolvedValueOnce(null)
  expect(await privateTaskForTurn(turn)).toBeUndefined()
  spyOn(links, 'sessionThreadResources').mockResolvedValueOnce(new Map([[turn.sessionId, []]]))
  expect(await privateTaskForTurn(turn)).toBeUndefined()
  spyOn(lark, 'getLarkAgentThreadBySessionId').mockResolvedValueOnce({} as never)
  expect(await privateTaskForTurn(turn)).toBeUndefined()
})

test('project recall uses only typed text, skipping attachments, hidden context and replaced sessions', async () => {
  const hidden = {
    type: 'data-model-context' as const,
    data: { text: 'Hidden attachment context' },
  }

  function permit(text: string) {
    const input = { ...message, parts: [{ type: 'text' as const, text }, hidden] }

    return projectGrantForTurn({ ...args, messages: [input] }, turn.turnKey, 0)
  }
  expect(permit('  ')).toBeUndefined()
  expect(permit(' /compact')).toBeUndefined()
  const grant = permit('Question')

  expect(await grant?.(session)).toMatchObject({ typedLength: 8 })
  task.claudeCodePreview = { ...task.claudeCodePreview!, forceNew: true }
  expect(await grant?.(session)).toBeUndefined()
})

test('pausing or making a task temporary suppresses access', async () => {
  spyOn(settings, 'memoryAllowed').mockResolvedValue(false)
  expect(await privateTaskForTurn(turn)).toBeUndefined()
})

import { expect, mock, test } from 'bun:test'

import { FileTouchIndex, fileTouchIndex } from './index'
import { prepareFileTouchTurn, steerFileNotice } from './preview'
import { observeFileTouchTurn } from './turn'

import { deliverOpenAbSessionUpdate } from '@/lib/claude-code-preview/openab-acp-updates'

import type { FileTouchScope } from './index'
import type { AgentConversation } from '@/lib/agent/db'
import type { PreviewAgentUpdate } from '@/lib/claude-code-preview/preview-agent-update'
import type { TeamSession } from '@/lib/claude-code-preview/team-openab-runtime'

const endpoint = { url: 'ws://runtime.invalid/acp', runtimeId: 'runtime', authKey: 'fixture' }
const scope: FileTouchScope = {
  teamId: 'team',
  sessionId: 'reader',
  runtimeId: 'runtime',
  root: '/checkout',
  ownerId: 'owner',
  actorId: 'owner',
  attachmentId: 'inner-reader',
  runtimeRoute: `${endpoint.url}|`,
}
const target = { turnKey: 'reader-turn', runtimeUrl: endpoint.url, active: () => true }
const supported = { agentCapabilities: { _meta: { 'ai.mexerica/quietBoundSteer': 1 } } }

function fixture() {
  const steerSession = mock(async (..._args: unknown[]): Promise<Record<string, unknown>> => ({
    outcome: 'injected',
    executionId: target.turnKey,
  }))
  const initialize = mock(async (): Promise<Record<string, unknown>> => supported)
  const close = mock(() => {})
  const row = {
    sessionId: 'reader',
    teamId: 'team',
    userId: 'owner',
    runtimeId: 'runtime',
    workspace: { path: '/checkout', runtimeId: 'runtime' },
    claudeCodePreview: { runtimeUrl: endpoint.url, openabSessionId: 'inner-reader' },
    claudeCodePreviewContext: { activeTurnKey: target.turnKey },
  } as AgentConversation
  const deps: NonNullable<Parameters<typeof steerFileNotice>[3]> = {
    conversation: mock(async () => row),
    resolve: mock(async () => ({ endpoint, runtime: 'claude-code' as const })),
    connect: mock(async () => ({ initialize, close, steerSession })),
    steer: mock(async ({ send, checkRefused, expectedTurnKey }) => {
      const result = await send(expectedTurnKey!)
      const error = checkRefused(result)

      if (error) throw error

      return result
    }),
  }

  return { close, deps, initialize, row, steerSession }
}

function deliver(observe: (update: PreviewAgentUpdate) => void, update: Record<string, unknown>) {
  deliverOpenAbSessionUpdate({
    cancelledSessions: new Set(),
    params: { sessionId: 'fixture', update },
    pending: [{ onAgentUpdate: observe }],
    notify: () => {},
  })
}

test('a completed edit steers the reader’s exact running turn with the file and affected range', async () => {
  const { deps, steerSession, close } = fixture()
  const index = new FileTouchIndex(Date.now, 1)
  const delivered = Promise.withResolvers<string>()
  const reader = index.start(scope, async (text) => {
    const result = await steerFileNotice(scope, target, text, deps)

    delivered.resolve(result)

    return result
  })
  const writer = index.start(
    { ...scope, sessionId: 'writer', attachmentId: 'inner-writer' },
    async () => 'discard',
  )
  const read = observeFileTouchTurn(scope.root, reader.record)
  const write = observeFileTouchTurn(scope.root, writer.record)

  deliver(read, {
    sessionUpdate: 'tool_call',
    toolCallId: 'same-id-on-both-sessions',
    status: 'in_progress',
    title: 'Read',
    rawInput: { file_path: './src/file.ts', offset: 10, limit: 31 },
  })
  deliver(read, {
    sessionUpdate: 'tool_call_update',
    toolCallId: 'same-id-on-both-sessions',
    status: 'completed',
  })
  deliver(write, {
    sessionUpdate: 'tool_call',
    toolCallId: 'same-id-on-both-sessions',
    title: 'Edit src/file.ts',
    kind: 'edit',
    _meta: { claudeCode: { toolName: 'Edit' } },
    status: 'in_progress',
    rawInput: { file_path: '/checkout/src/file.ts', new_string: 'never relay this' },
  })
  deliver(write, {
    sessionUpdate: 'tool_call_update',
    toolCallId: 'same-id-on-both-sessions',
    status: 'completed',
  })
  deliver(write, {
    sessionUpdate: 'tool_call_update',
    toolCallId: 'same-id-on-both-sessions',
    _meta: {
      claudeCode: {
        toolName: 'Edit',
        toolResponse: {
          filePath: '/checkout/src/file.ts',
          structuredPatch: [{ oldStart: 20, lines: Array(16).fill('-previous content') }],
        },
      },
    },
  })
  const keepAlive = setTimeout(() => delivered.reject(new Error('No warning was delivered')), 1_000)

  try {
    expect(await delivered.promise).toBe('delivered')
    expect(deps.steer).toHaveBeenCalledTimes(1)
    expect(steerSession).toHaveBeenCalledTimes(1)
    const [sessionId, text, id, attachments, lead, turnKey, options] = steerSession.mock.calls[0]!

    expect(sessionId).toBe('inner-reader')
    expect(text).toContain('Possible overlap: "src/file.ts", lines 20–35')
    expect(text).not.toContain('never relay this')
    expect(text).not.toContain('/checkout')
    expect(id).toEqual(expect.any(String))
    expect(attachments).toEqual([])
    expect(lead).toBe('')
    expect(turnKey).toBe('reader-turn')
    expect(options).toEqual({ quiet: true })
    expect(close).toHaveBeenCalledTimes(1)
  } finally {
    clearTimeout(keepAlive)
    reader.stop()
    writer.stop()
  }
})

test.each([false, true])('consumes an accepted fallback (cancelled: %s)', async (cancelled) => {
  const reader = fileTouchIndex.start(
    scope,
    async () => 'discard',
    () => false,
  )
  const source = { ...scope, sessionId: 'fallback-writer', attachmentId: 'fallback-writer' }
  const writer = fileTouchIndex.start(source, async () => 'discard')
  const activeTurn = { cancelled: false }
  const session = {
    teamId: scope.teamId,
    conversationId: scope.sessionId,
    openabSessionId: scope.attachmentId,
    userId: scope.ownerId,
    activeTurn,
    endpoint,
    runtime: { workingDirectory: scope.root },
  } as TeamSession
  const revoke = mock(async () => false)
  const controller = new AbortController()
  const args = { userId: scope.actorId, turnKey: 'next-turn', signal: controller.signal }

  try {
    reader.record({ mode: 'read', path: 'sample.ts' })
    writer.record({ mode: 'write', path: 'sample.ts' })
    reader.stop()
    expect(
      prepareFileTouchTurn(session, { ...args, compaction: {} }, activeTurn, false, revoke),
    ).toBeUndefined()
    expect(revoke).not.toHaveBeenCalled()
    const denied = prepareFileTouchTurn(session, args, activeTurn, false, revoke)

    expect(await denied?.lead()).toBeUndefined()
    expect(revoke).toHaveBeenCalledWith({
      teamId: scope.teamId,
      sessionId: scope.sessionId,
      turnKey: 'next-turn',
    })
    expect(fileTouchIndex.pending(scope)).toBeDefined()

    revoke.mockResolvedValueOnce(true)
    const accepted = prepareFileTouchTurn(session, args, activeTurn, false, revoke)

    expect(await accepted?.lead()).toContain('"sample.ts"')
    expect(fileTouchIndex.pending(scope)).toBeDefined()
    if (cancelled) {
      activeTurn.cancelled = true
      controller.abort()
    }
    accepted?.accepted()
    expect(fileTouchIndex.pending(scope)).toBeUndefined()
    accepted?.stop()
  } finally {
    fileTouchIndex.release(scope.teamId, scope.sessionId)
    fileTouchIndex.release(source.teamId, source.sessionId)
  }
})

test('uses the next prompt on an older gateway, on a stale turn, or on a definite pre-delivery refusal', async () => {
  const { deps, initialize, steerSession } = fixture()

  initialize.mockResolvedValueOnce({})
  expect(await steerFileNotice(scope, target, 'notice', deps)).toBe('defer')
  expect(await steerFileNotice(scope, { ...target, turnKey: 'ended' }, 'notice', deps)).toBe(
    'defer',
  )
  expect(deps.steer).not.toHaveBeenCalled()
  expect(steerSession).not.toHaveBeenCalled()
  steerSession.mockResolvedValueOnce({ outcome: 'refused', preDeliveryRefusal: true })
  expect(await steerFileNotice(scope, target, 'notice', deps)).toBe('defer')
  expect(steerSession).toHaveBeenCalledTimes(1)
})

test('does not reuse a warning after a move, archive, or uncertain delivery', async () => {
  const { deps, row, steerSession } = fixture()

  expect(await steerFileNotice({ ...scope, root: '/copied' }, target, 'notice', deps)).toBe(
    'discard',
  )
  expect(await steerFileNotice({ ...scope, teamId: 'other' }, target, 'notice', deps)).toBe(
    'discard',
  )
  row.archivedAt = new Date()
  expect(await steerFileNotice(scope, target, 'notice', deps)).toBe('discard')
  delete row.archivedAt
  expect(deps.connect).not.toHaveBeenCalled()
  steerSession.mockResolvedValueOnce({ outcome: 'promptRequired' })
  expect(await steerFileNotice(scope, target, 'notice', deps)).toBe('discard')
  steerSession.mockRejectedValueOnce(new Error('unknown outcome'))
  expect(await steerFileNotice(scope, target, 'notice', deps)).toBe('discard')
})

import { describe, expect, test } from 'bun:test'

import { requeuedAfter } from '@/lib/agent/undelivered-send'
import { systemSender } from '@/lib/agent/message-metadata'
import { answerPermissionRequest } from '@/lib/claude-code-preview/openab-acp-permission'
import { permissionAfterPluginRead } from '@/mexerica/plugins/turn-guard'

import { loadWriteDoubtLead } from './write-doubt-prompt'
import { guardMcpWriteDoubts } from './write-doubt-permission'

import type { WriteDoubtSummary } from './write-doubt-types'
import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'
import type { PendingUserMessage } from '@/lib/agent/pending-messages'

const realOptions = [
  { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
  { optionId: 'allow-always', name: 'Always allow', kind: 'allow_always' },
  { optionId: 'reject-once', name: 'Reject', kind: 'reject_once' },
]

const doubtFor = (tool: string): WriteDoubtSummary => ({
  id: 'd-real',
  canonicalTool: tool,
  displayName: tool,
  inputHash: 'h1',
  argSummary: 'args',
  startedAt: new Date('2026-12-17T00:00:00.000Z'),
  doubtReason: 'timeout',
  doubtedAt: new Date('2026-12-17T00:01:00.000Z'),
})

describe('claude-agent-acp real wire shape & fail-closed hardening', () => {
  test.each([
    {
      canonical: 'Bash',
      title: 'git push origin main',
      kind: 'execute',
      rawInput: { command: 'git push origin main' },
    },
    {
      canonical: 'Edit',
      title: 'Edit `src/a.ts`',
      kind: 'edit',
      rawInput: { file_path: 'src/a.ts' },
    },
  ])(
    'blocks Full Access and allow_always through real ACP permission payload for $canonical',
    async ({ canonical, title, kind, rawInput }) => {
      const frames: Record<string, unknown>[] = []
      const settled: { id: string; settlement: string }[] = []
      const sent: unknown[] = []

      await answerPermissionRequest({
        params: {
          sessionId: 'openab-1',
          toolCall: {
            toolCallId: `call-${canonical}`,
            title,
            kind,
            rawInput,
            _meta: { claudeCode: { toolName: canonical } },
          },
          options: realOptions,
        },
        targets: [
          {
            sessionId: 'openab-1',
            onPermissionRequest: (request) =>
              permissionAfterPluginRead(
                {
                  teamId: 't1',
                  turnKey: 'turn-2',
                  userId: 'u1',
                  conversationId: 'conv-1',
                  request,
                  emit: (frame) => frames.push(frame),
                  handleTool: () => undefined,
                },
                {
                  turnRead: async () => false,
                  held: async () => false,
                  bridge: {
                    getSessionBypass: async () => true,
                    registerWait: async (w) => ({ ...w, waitId: 'w1', createdAt: 0 }),
                    hasPendingMessages: async () => false,
                    inOwnerBotChat: async () => true,
                    awaitDecision: async () => ({
                      timedOut: false as const,
                      decision: {
                        userId: 'u1',
                        sessionId: 'conv-1',
                        waitId: 'w1',
                        resolvedAt: 1,
                        payload: { decision: 'approved', selectedOptionId: 'allow-once' },
                      },
                    }),
                  },
                  writeDoubt: {
                    reconcile: async () => 0,
                    findDoubt: async (_t, _s, tool) =>
                      tool === canonical ? doubtFor(canonical) : null,
                    markWaiting: async () => undefined,
                    recordOpen: async () => true,
                    discardUnstarted: async () => undefined,
                    settleDoubt: async (_t, _s, id, st) => {
                      settled.push({ id, settlement: st })

                      return true
                    },
                  },
                },
              ),
          },
        ],
        send: (outcome) => sent.push(outcome),
      })

      expect(sent).toEqual([{ outcome: { outcome: 'selected', optionId: 'allow-once' } }])
      expect(
        frames.find((f) => f.type === 'authorization-decision' && f.decision === 'require_auth')
          ?.reason,
      ).toBe('interrupted_write_doubt')
      expect(frames.find((f) => f.type === 'tool-approval-request')?.options).toEqual([
        { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
        { optionId: 'reject-once', name: 'Reject', kind: 'reject_once' },
      ])
      expect(settled).toEqual([{ id: 'd-real', settlement: 'redone_by_user' }])
    },
  )

  test('blocks knownTool.acpToolName without _meta on permission request', async () => {
    const frames: Record<string, unknown>[] = []
    const outcome = await permissionAfterPluginRead(
      {
        teamId: 't1',
        turnKey: 'turn-2',
        userId: 'u1',
        conversationId: 'conv-1',
        request: {
          sessionId: 'openab-1',
          toolCall: {
            toolCallId: 'c1',
            title: 'Edit `src/index.ts`',
            rawInput: { file_path: 'src/index.ts' },
          },
          options: realOptions,
        },
        knownTool: { acpToolName: 'Edit' },
        emit: (frame) => frames.push(frame),
        handleTool: () => undefined,
      },
      {
        turnRead: async () => false,
        held: async () => false,
        bridge: {
          getSessionBypass: async () => true,
          registerWait: async (w) => ({ ...w, waitId: 'w1', createdAt: 0 }),
          hasPendingMessages: async () => false,
          inOwnerBotChat: async () => true,
          awaitDecision: async () => ({
            timedOut: false as const,
            decision: {
              userId: 'u1',
              sessionId: 'conv-1',
              waitId: 'w1',
              resolvedAt: 1,
              payload: { decision: 'approved', selectedOptionId: 'allow-once' },
            },
          }),
        },
        writeDoubt: {
          reconcile: async () => 0,
          findDoubt: async (_t, _s, tool) => (tool === 'Edit' ? doubtFor('Edit') : null),
          markWaiting: async () => undefined,
          recordOpen: async () => true,
          discardUnstarted: async () => undefined,
          settleDoubt: async () => true,
        },
      },
    )

    expect(outcome).toEqual({ outcome: { outcome: 'selected', optionId: 'allow-once' } })
    expect(
      frames.find((f) => f.type === 'authorization-decision' && f.decision === 'require_auth')
        ?.reason,
    ).toBe('interrupted_write_doubt')
  })

  test('ask_user never marks write doubts verified and DB read errors fail closed', async () => {
    const marked: string[] = []
    const ctx: PreviewToolContext = {
      userId: 'u1',
      teamId: 't1',
      sessionId: 's1',
      turnKey: 'turn-2',
      locale: 'en',
    }
    const mod: PreviewToolModule = {
      definitions: [],
      handlers: () => ({
        ask_user: async () => ({ content: [{ type: 'text', text: 'asked' }] }),
        channel_post: async () => ({ content: [{ type: 'text', text: 'posted' }] }),
      }),
    }
    const handlers = guardMcpWriteDoubts([mod], ctx, {
      findDoubt: async () => doubtFor('channel_post'),
      markRead: async (_t, _s, _k, tool) => {
        marked.push(tool)
      },
    })[0]!.handlers(ctx)

    await handlers.ask_user!({})
    expect(marked).toEqual([])
    const blocked = await handlers.channel_post!({})

    expect(blocked.isError).toBe(true)
    expect(JSON.stringify(blocked)).toContain('Run a read-only check first')

    const wake: PendingUserMessage = {
      id: 'w',
      renderedText: 'wake',
      source: 'agent.resource',
      receivedAt: new Date().toISOString(),
      metadata: systemSender('channel:c1', '#c1'),
    }
    const again = await requeuedAfter(
      { userId: 'u1', teamId: 't1', targetSessionId: 's1' },
      [wake],
      false,
      async () => {
        throw new Error('mongo read timeout')
      },
    )

    expect(again(wake)).toBeUndefined()

    const failingCol = {
      createIndex: async () => 'idx',
      findOne: async () => null,
      countDocuments: async () => 0,
      updateOne: async () => ({
        matchedCount: 0,
        modifiedCount: 0,
        upsertedCount: 0,
        upsertedId: null,
        acknowledged: true,
      }),
      updateMany: async () => {
        throw new Error('mongo read timeout')
      },
      find: () => ({ sort: () => ({ limit: () => ({ toArray: async () => [] }) }) }),
    }
    const lead = await loadWriteDoubtLead('t1', 's1', 'turn-2', failingCol as never)

    expect(lead).toContain('[INTERRUPTED_WRITE_RECOVERY]')
    expect(lead).toContain('previous_side_effect')
  })
})

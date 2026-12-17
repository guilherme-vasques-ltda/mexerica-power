import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import {
  approvedFirst,
  approveAppForComputerUse,
} from '@/lib/claude-code-preview/preview-tools/local-cua-approval'
import { useDb } from '@/lib/test/doubles/db'
import { askChatCardOutcome } from '@/mexerica/computer-access/access-card'
import { commandApproval } from '@/mexerica/computer-access/command-approval'

import { promoteSessionOpenStepsToDoubt, recordOpenWriteStep } from './write-doubt-store'

import type { WriteStepGuardCollection } from './write-doubt-store'
import type { WriteStepGuardDoc } from './write-doubt-types'
import type * as dbActual from '@/lib/db'
import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'

function localGuardCollection(): WriteStepGuardCollection {
  const docs: WriteStepGuardDoc[] = []
  const match = (d: WriteStepGuardDoc, f: Record<string, unknown>) =>
    Object.entries(f).every(([k, v]) => {
      const a = (d as unknown as Record<string, unknown>)[k]

      if (v && typeof v === 'object' && '$in' in v && Array.isArray(v.$in))
        return v.$in.some((x) => String(x) === String(a))

      return String(a) === String(v)
    })

  return {
    createIndex: async () => 'idx',
    findOne: (async (f: Record<string, unknown>) =>
      docs.find((d) => match(d, f)) ?? null) as unknown as WriteStepGuardCollection['findOne'],
    countDocuments: async (f) => docs.filter((d) => match(d, f as Record<string, unknown>)).length,
    updateOne: async (f, u, opts) => {
      const idx = docs.findIndex((d) => match(d, f as Record<string, unknown>))
      const upd = u as { $set?: Record<string, unknown>; $setOnInsert?: Record<string, unknown> }

      if (idx >= 0) {
        Object.assign(docs[idx]!, upd.$set ?? {})

        return {
          matchedCount: 1,
          modifiedCount: 1,
          upsertedCount: 0,
          upsertedId: null,
          acknowledged: true,
        }
      }
      if ((opts as { upsert?: boolean } | undefined)?.upsert) {
        const created = { _id: new ObjectId(), ...(upd.$setOnInsert ?? {}) } as WriteStepGuardDoc

        docs.push(created)

        return {
          matchedCount: 0,
          modifiedCount: 0,
          upsertedCount: 1,
          upsertedId: created._id!,
          acknowledged: true,
        }
      }

      return {
        matchedCount: 0,
        modifiedCount: 0,
        upsertedCount: 0,
        upsertedId: null,
        acknowledged: true,
      }
    },
    updateMany: async (f, u) => {
      let modifiedCount = 0

      for (const d of docs) {
        if (match(d, f as Record<string, unknown>)) {
          Object.assign(d, (u as { $set?: Record<string, unknown> }).$set ?? {})
          modifiedCount++
        }
      }

      return {
        matchedCount: modifiedCount,
        modifiedCount,
        upsertedCount: 0,
        upsertedId: null,
        acknowledged: true,
      }
    },
    find: ((f: Record<string, unknown>) => {
      const list = docs.filter((d) => match(d, f))

      return { sort: () => ({ limit: () => ({ toArray: async () => list }) }) }
    }) as unknown as WriteStepGuardCollection['find'],
  }
}

const col = localGuardCollection()

useDb({
  db: (() => ({
    collection: () => col,
  })) as unknown as typeof dbActual.db,
})

describe('secondary approval doors block Full Access under active write doubts', () => {
  test('commandApproval forces card in Full Access when local_exec has a doubt and settles on decision', async () => {
    await recordOpenWriteStep({
      teamId: 't-sec',
      sessionId: 's-sec',
      toolCallId: 'exec-1',
      turnKey: 'turn-1',
      canonicalTool: 'local_exec',
      displayName: 'local_exec',
      inputHash: 'h1',
      argSummary: 'rm -rf',
    })
    await promoteSessionOpenStepsToDoubt('t-sec', 's-sec', 'timeout')

    let asked = 0
    const approve = commandApproval(
      { userId: 'u1', teamId: 't-sec', sessionId: 's-sec', origin: 'user' },
      undefined,
      {
        bypass: async () => true,
        ask: async () => {
          asked++

          return 'approved'
        },
        ownerBotChat: async () => null,
      },
    )

    expect(approve).toBeDefined()
    const refusal = await approve!({ deviceId: 'd1', label: 'Mac' }, 'echo ok')

    expect(refusal).toBeNull()
    expect(asked).toBe(1)

    // Doubt was settled on human approval -> subsequent Full Access call bypasses again.
    const second = await approve!({ deviceId: 'd1', label: 'Mac' }, 'echo ok')

    expect(second).toBeNull()
    expect(asked).toBe(1)
  })

  test('local-cua-approval ignores Full Access when local_cua or local_browser has an open doubt', async () => {
    await recordOpenWriteStep({
      teamId: 't-sec',
      sessionId: 's-cua',
      toolCallId: 'cua-1',
      turnKey: 'turn-1',
      canonicalTool: 'local_cua',
      displayName: 'local_cua',
      inputHash: 'h2',
      argSummary: 'click',
    })
    await promoteSessionOpenStepsToDoubt('t-sec', 's-cua', 'error')

    const ctx: PreviewToolContext = {
      userId: 'u1',
      teamId: 't-sec',
      sessionId: 's-cua',
      locale: 'en',
      agentRuntime: 'opencode',
    }
    let waits = 0
    const deps = {
      bypass: async () => true,
      publish: async () => undefined,
      register: async (w: { waitId?: string; userId: string; sessionId: string }) => {
        waits++

        return {
          ...w,
          waitId: w.waitId ?? 'w',
          kind: 'authorization-rule' as const,
          ref: 'r',
          createdAt: 0,
        }
      },
      await: async () => ({
        status: 'decided' as const,
        decision: { payload: { decision: 'rejected' }, resolvedAt: 1 },
      }),
      timeoutMs: 1000,
      ownerBotChat: async () => false,
    }

    const ok = await approveAppForComputerUse(
      ctx,
      { message: 'Control app', meta: {} },
      deps as unknown as Parameters<typeof approveAppForComputerUse>[2],
    )

    expect(ok).toBe(false)
    expect(waits).toBe(1)

    await recordOpenWriteStep({
      teamId: 't-sec',
      sessionId: 's-cua',
      toolCallId: 'br-1',
      turnKey: 'turn-1',
      canonicalTool: 'local_browser',
      displayName: 'local_browser',
      inputHash: 'h3',
      argSummary: 'open',
    })
    await promoteSessionOpenStepsToDoubt('t-sec', 's-cua', 'disconnect')

    const mod: PreviewToolModule = {
      definitions: [],
      handlers: () => ({
        local_browser: async () => ({ content: [{ type: 'text', text: 'ok' }] }),
      }),
    }
    const gated = approvedFirst(
      mod,
      ['local_browser'],
      deps as unknown as Parameters<typeof approvedFirst>[2],
    ).handlers(ctx)
    const out = await gated.local_browser!({})

    expect(out.isError).toBe(true)
    expect(waits).toBe(2)
  })

  test('commandApproval keeps doubt open on superseded, cancelled, or failing card outcomes', async () => {
    await recordOpenWriteStep({
      teamId: 't-sec',
      sessionId: 's-cancel',
      toolCallId: 'exec-cancel-1',
      turnKey: 'turn-1',
      canonicalTool: 'local_exec',
      displayName: 'local_exec',
      inputHash: 'hc',
      argSummary: 'git push origin main',
    })
    await promoteSessionOpenStepsToDoubt('t-sec', 's-cancel', 'timeout')

    const outcomes = [
      {
        status: 'decided' as const,
        decision: { payload: { decision: 'rejected', reason: 'superseded_by_user_message' } },
      },
      { status: 'unanswered' as const, payload: {}, cardText: 'cancelled' },
      { status: 'unanswered' as const, payload: { timedOut: true }, cardText: 'timed out' },
      { status: 'decided' as const, decision: { payload: { decision: 'rejected' } } },
    ]
    let asks = 0
    const askWith = async (
      ctx: { userId: string; sessionId: string; conversationOwnerUserId?: string },
      input: Parameters<typeof askChatCardOutcome>[1],
    ) => {
      asks++
      const next = outcomes.shift()

      if (!next) throw new Error('wait store error')

      return askChatCardOutcome(ctx, input, {
        publish: async () => {},
        register: async () => {},
        awaitDecision: async () => next,
        timeoutMs: 1_000,
      })
    }
    const approve = commandApproval(
      { userId: 'u1', teamId: 't-sec', sessionId: 's-cancel', origin: 'user' },
      undefined,
      { bypass: async () => true, ask: askWith, ownerBotChat: async () => null },
    )!

    // 1. Superseded -> NOT_APPROVED, doubt stays open -> next call still prompts.
    expect(await approve({ deviceId: 'd1', label: 'Mac' }, 'git push origin main')).toContain(
      'not approved',
    )
    // 2. Non-timeout unanswered -> NOT_APPROVED, doubt stays open.
    expect(await approve({ deviceId: 'd1', label: 'Mac' }, 'git push origin main')).toContain(
      'not approved',
    )
    // 3. Timeout -> unanswered notice, doubt stays open.
    expect(await approve({ deviceId: 'd1', label: 'Mac' }, 'git push origin main')).toContain(
      'did not arrive in time',
    )
    expect(asks).toBe(3)
    // Different command so unanswered cache does not short-circuit; explicit deny settles doubt.
    expect(await approve({ deviceId: 'd1', label: 'Mac' }, 'git push origin feat')).toContain(
      'not approved',
    )
    expect(asks).toBe(4)

    // Thrown ask error while re-doubted also keeps doubt open.
    await recordOpenWriteStep({
      teamId: 't-sec',
      sessionId: 's-cancel',
      toolCallId: 'exec-cancel-2',
      turnKey: 'turn-2',
      canonicalTool: 'local_exec',
      displayName: 'local_exec',
      inputHash: 'hc2',
      argSummary: 'git push',
    })
    await promoteSessionOpenStepsToDoubt('t-sec', 's-cancel', 'timeout')
    expect(await approve({ deviceId: 'd1', label: 'Mac' }, 'git push origin x')).toContain(
      'not approved',
    )
    expect(asks).toBe(5)
    expect(
      await col.findOne({ teamId: 't-sec', sessionId: 's-cancel', state: 'doubt' }),
    ).not.toBeNull()
  })
})

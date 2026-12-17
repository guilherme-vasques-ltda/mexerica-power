import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { requeuedAfter } from '@/lib/agent/undelivered-send'
import { systemSender } from '@/lib/agent/message-metadata'

import { createWriteDoubtTracker, recordAutonomousToolWriteGuard } from './write-doubt-lifecycle'
import {
  closeWriteStep,
  discardUnstartedStep,
  listOpenDoubts,
  markReadCheckObserved,
  promoteStepToDoubt,
  promoteTurnOpenStepsToDoubt,
  recordOpenWriteStep,
  settleVerifiedDoubtsOnCleanFinish,
} from './write-doubt-store'

import type { WriteDoubtLifecycleStore } from './write-doubt-lifecycle'
import type { WriteStepGuardCollection } from './write-doubt-store'
import type { WriteStepGuardDoc } from './write-doubt-types'
import type { PendingUserMessage } from '@/lib/agent/pending-messages'

function localGuardCollection(): WriteStepGuardCollection {
  const docs: WriteStepGuardDoc[] = []
  const match = (d: Record<string, unknown>, f: Record<string, unknown>): boolean =>
    Object.entries(f).every(([k, v]) => {
      if (k === '$or' && Array.isArray(v))
        return v.some((sub) => match(d, sub as Record<string, unknown>))
      const a = d[k]

      if (v && typeof v === 'object' && !(v instanceof ObjectId) && !(v instanceof Date)) {
        const op = v as Record<string, unknown>

        if ('$in' in op && Array.isArray(op.$in)) return op.$in.some((x) => String(x) === String(a))
        if ('$ne' in op) return String(a) !== String(op.$ne)
        if ('$nin' in op && Array.isArray(op.$nin))
          return !op.$nin.some((x) => String(x) === String(a))
      }

      return String(a) === String(v)
    })

  return {
    createIndex: async () => 'idx',
    findOne: (async (f: Record<string, unknown>) =>
      docs.find((d) => match(d as unknown as Record<string, unknown>, f)) ??
      null) as unknown as WriteStepGuardCollection['findOne'],
    countDocuments: async (f) =>
      docs.filter((d) =>
        match(d as unknown as Record<string, unknown>, f as Record<string, unknown>),
      ).length,
    updateOne: async (f, u, opts) => {
      const idx = docs.findIndex((d) =>
        match(d as unknown as Record<string, unknown>, f as Record<string, unknown>),
      )
      const upd = u as {
        $set?: Record<string, unknown>
        $setOnInsert?: Record<string, unknown>
        $unset?: Record<string, unknown>
      }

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
        if (match(d as unknown as Record<string, unknown>, f as Record<string, unknown>)) {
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
      const list = docs.filter((d) => match(d as unknown as Record<string, unknown>, f))

      return { sort: () => ({ limit: () => ({ toArray: async () => list }) }) }
    }) as unknown as WriteStepGuardCollection['find'],
  }
}

function memoryLifecycleStore(col: WriteStepGuardCollection): WriteDoubtLifecycleStore {
  return {
    recordOpenWriteStep: (input, opts) => recordOpenWriteStep(input, opts, col),
    discardUnstartedStep: (t, s, id) => discardUnstartedStep(t, s, id, col),
    closeWriteStep: (t, s, id, opts) => closeWriteStep(t, s, id, opts, col),
    promoteStepToDoubt: (t, s, id, reason) => promoteStepToDoubt(t, s, id, reason, col),
    promoteTurnOpenStepsToDoubt: (t, s, k, reason) =>
      promoteTurnOpenStepsToDoubt(t, s, k, reason, col),
    markReadCheckObserved: (t, s, k, tool) => markReadCheckObserved(t, s, k, tool, col),
    settleVerifiedDoubtsOnCleanFinish: (t, s, k, retried) =>
      settleVerifiedDoubtsOnCleanFinish(t, s, k, retried, col),
  }
}

describe('write-doubt lifecycle & MEP-470 compatibility', () => {
  test('MEP-470 RunHandoff keeps open writes open so adopting replica closes cleanly', async () => {
    const col = localGuardCollection()
    const store = memoryLifecycleStore(col)
    const tracker = createWriteDoubtTracker({
      teamId: 't1',
      sessionId: 's1',
      turnKey: 'turn-handoff',
      store,
    })

    tracker.onToolUpdate({
      kind: 'tool',
      toolCallId: 'bash-1',
      title: 'Bash',
      status: 'in_progress',
      acpCall: { started: true, tool: 'Bash' },
      rawInput: { command: 'deploy.sh' },
    })
    await tracker.onHandedOff()
    expect(await listOpenDoubts('t1', 's1', 10, col)).toEqual([])

    // Adopting replica receives completion and closes the open step without false positive.
    await closeWriteStep('t1', 's1', 'bash-1', {}, col)
    expect(await listOpenDoubts('t1', 's1', 10, col)).toEqual([])
    const doc = await col.findOne({ teamId: 't1', sessionId: 's1', toolCallId: 'bash-1' })

    expect(doc?.state).toBe('closed')
  })

  test('failed turn promotes open writes to doubt, and clean read-first recovery settles them', async () => {
    const col = localGuardCollection()
    const store = memoryLifecycleStore(col)
    const t1 = createWriteDoubtTracker({
      teamId: 't1',
      sessionId: 's1',
      turnKey: 'turn-1',
      store,
    })

    t1.onToolUpdate({
      kind: 'tool',
      toolCallId: 'edit-1',
      title: 'Edit',
      status: 'in_progress',
      acpCall: { started: true, tool: 'Edit' },
      rawInput: { file_path: 'a.ts' },
    })
    await t1.onInterrupted(new Error('Timed out waiting for agent backend'), false)

    const doubts = await listOpenDoubts('t1', 's1', 10, col)

    expect(doubts).toHaveLength(1)
    expect(doubts[0]?.doubtReason).toBe('timeout')

    // Turn 2 reads state and also fails -> doubt must remain open.
    const t2 = createWriteDoubtTracker({ teamId: 't1', sessionId: 's1', turnKey: 'turn-2', store })

    t2.onToolUpdate({
      kind: 'tool',
      toolCallId: 'read-1',
      title: 'Read',
      status: 'completed',
      acpCall: { started: true, tool: 'Read' },
      rawInput: { file_path: 'a.ts' },
    })
    await t2.onInterrupted(new Error('network error'), false)
    expect(await listOpenDoubts('t1', 's1', 10, col)).toHaveLength(1)

    // Turn 3 reads state and finishes cleanly without repeating Edit -> settles verified_not_retried.
    const t3 = createWriteDoubtTracker({ teamId: 't1', sessionId: 's1', turnKey: 'turn-3', store })

    t3.onToolUpdate({
      kind: 'tool',
      toolCallId: 'read-2',
      title: 'Read',
      status: 'completed',
      acpCall: { started: true, tool: 'Read' },
      rawInput: { file_path: 'a.ts' },
    })
    await t3.onCleanFinish()
    expect(await listOpenDoubts('t1', 's1', 10, col)).toEqual([])
    const settledDoc = await col.findOne({ teamId: 't1', sessionId: 's1', toolCallId: 'edit-1' })

    expect(settledDoc?.settlement).toBe('verified_not_retried')
  })

  test('requeuedAfter blocks both triggers and channel wakes when blocking write doubts exist', async () => {
    const wake: PendingUserMessage = {
      id: 'wake-1',
      renderedText: 'New posts in #ops',
      source: 'agent.resource',
      receivedAt: new Date().toISOString(),
      metadata: systemSender('channel:ops', '#ops'),
    }
    const trigger: PendingUserMessage = {
      id: 'trig-1',
      renderedText: 'Run schedule',
      source: 'agent.resource',
      receivedAt: new Date().toISOString(),
      metadata: systemSender('trigger:0123456789abcdef01234567', 'Job'),
    }

    const blocked = await requeuedAfter(
      { userId: 'u1', teamId: 't1', targetSessionId: 's1' },
      [wake, trigger],
      false,
      async () => true,
    )

    expect(blocked(wake)).toBeUndefined()
    expect(blocked(trigger)).toBeUndefined()

    const clear = await requeuedAfter(
      { userId: 'u1', teamId: 't1', targetSessionId: 's1' },
      [wake, trigger],
      false,
      async () => false,
    )

    expect(clear(wake)).toBe('ops')
    expect(clear(trigger)).toBe('0123456789abcdef01234567')
  })

  test('recordAutonomousToolWriteGuard serializes in_progress before concurrent completed on the same toolCallId', async () => {
    const base = localGuardCollection()
    let releaseFind!: () => void
    const delayFind = new Promise<void>((resolve) => {
      releaseFind = resolve
    })
    let calls = 0
    const slowCol: WriteStepGuardCollection = {
      ...base,
      findOne: (async (filter: Parameters<WriteStepGuardCollection['findOne']>[0]) => {
        if (++calls === 1) await delayFind

        return base.findOne(filter)
      }) as WriteStepGuardCollection['findOne'],
    }
    const store = memoryLifecycleStore(slowCol)

    const p1 = recordAutonomousToolWriteGuard(
      't1',
      's-auto',
      'turn-auto',
      {
        kind: 'tool',
        toolCallId: 'auto-bash-1',
        title: 'Bash',
        status: 'in_progress',
        acpCall: { started: true, tool: 'Bash' },
        rawInput: { command: 'git commit -m ok' },
      },
      store,
    )
    const p2 = recordAutonomousToolWriteGuard(
      't1',
      's-auto',
      'turn-auto',
      {
        kind: 'tool',
        toolCallId: 'auto-bash-1',
        title: 'Bash',
        status: 'completed',
        acpCall: { started: true, tool: 'Bash' },
        rawInput: { command: 'git commit -m ok' },
      },
      store,
    )

    // Give p1 a microtask tick to enter slow findOne, then release it.
    await Promise.resolve()
    releaseFind()
    await Promise.all([p1, p2])

    const row = await base.findOne({ teamId: 't1', sessionId: 's-auto', toolCallId: 'auto-bash-1' })

    expect(row?.state).toBe('closed')
    expect(await listOpenDoubts('t1', 's-auto', 10, base)).toEqual([])
  })
})

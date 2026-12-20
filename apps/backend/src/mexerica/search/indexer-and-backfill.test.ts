// Original clean-room tests for Mexerica (MEP-898).
import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { BACKFILL_STATE_ID, isSearchBackfillPending, runMessageSearchBackfill } from './backfill'
import { indexMessageBatch, scheduleMessagesIndexSync } from './indexer'

import type { MessageSearchDoc, SearchBackfillStateDoc } from './types'
import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'

const brokenCol = () =>
  ({
    bulkWrite: async () => {
      throw new Error('mongo unavailable')
    },
  }) as never

describe('indexer fail-soft behavior', () => {
  test('indexMessageBatch propagates errors when awaited, while scheduleMessagesIndexSync never throws', async () => {
    await expect(
      indexMessageBatch(
        {
          teamId: 'team-1',
          sessionId: 's1',
          ownerUserId: 'u1',
          messages: [
            {
              messageId: 'm1',
              index: 0,
              role: 'user',
              parts: [{ type: 'text', text: 'hello world' }],
              createdAt: new Date(),
              updatedAt: new Date(),
            },
          ],
        },
        {
          messageSearchIndexCollection: brokenCol,
          attachmentTextsCollection: () => ({ find: () => ({ toArray: async () => [] }) }) as never,
        },
      ),
    ).rejects.toThrow('mongo unavailable')

    expect(() =>
      scheduleMessagesIndexSync({
        teamId: 'team-1',
        sessionId: 's1',
        ownerUserId: 'u1',
        messages: [],
      }),
    ).not.toThrow()
  })
})

describe('resumable background backfill', () => {
  test('processes batches with watermark persistence and updates isSearchBackfillPending', async () => {
    const id1 = new ObjectId()
    const id2 = new ObjectId()
    const messages: AgentMessage[] = [
      {
        _id: id1,
        sessionId: 's1',
        userId: 'u1',
        messageId: 'm1',
        index: 0,
        role: 'user',
        parts: [{ type: 'text', text: 'first historical message' }],
        createdAt: new Date('2026-12-01T00:00:00Z'),
        updatedAt: new Date('2026-12-01T00:00:00Z'),
      },
      {
        _id: id2,
        sessionId: 's2',
        userId: 'u1',
        messageId: 'm2',
        index: 0,
        role: 'assistant',
        parts: [{ type: 'text', text: 'berga hidden message' }],
        createdAt: new Date('2026-12-01T00:01:00Z'),
        updatedAt: new Date('2026-12-01T00:01:00Z'),
      },
    ]
    const conversations: Partial<AgentConversation>[] = [
      { sessionId: 's1', userId: 'u1', teamId: 'team-1' },
      { sessionId: 's2', userId: 'u1', teamId: 'team-1', metadata: { source: 'agent.berga' } },
    ]
    const stateBox: { doc: SearchBackfillStateDoc | null } = { doc: null }
    const indexed = new Map<string, MessageSearchDoc>()

    const stateCol = () =>
      ({
        findOne: async () => stateBox.doc,
        updateOne: async (_filter: unknown, update: { $set?: Partial<SearchBackfillStateDoc> }) => {
          stateBox.doc = {
            _id: BACKFILL_STATE_ID,
            updatedAt: new Date(),
            ...stateBox.doc,
            ...update.$set,
          }

          return { acknowledged: true }
        },
      }) as never

    expect(await isSearchBackfillPending({ backfillStateCollection: stateCol })).toBe(true)

    await runMessageSearchBackfill({
      leaseOwner: 'worker-1',
      sleep: async () => {},
      backfillStateCollection: stateCol,
      messagesCollection: () =>
        ({
          find: (filter: { _id?: { $gt?: ObjectId } }) => {
            const gt = filter._id?.$gt?.toHexString()
            const filtered = messages.filter((m) => !gt || m._id!.toHexString() > gt)

            return { sort: () => ({ limit: () => ({ toArray: async () => filtered }) }) }
          },
        }) as never,
      conversationsCollection: () =>
        ({
          find: () => ({ toArray: async () => conversations }),
        }) as never,
      attachmentTextsCollection: () =>
        ({
          find: () => ({ toArray: async () => [] }),
        }) as never,
      messageSearchIndexCollection: () =>
        ({
          bulkWrite: async (
            ops: { updateOne?: { filter: { _id: string }; update: { $set: MessageSearchDoc } } }[],
          ) => {
            for (const op of ops) {
              if (op.updateOne) indexed.set(op.updateOne.filter._id, op.updateOne.update.$set)
            }

            return { acknowledged: true }
          },
        }) as never,
    })

    expect([...indexed.keys()]).toEqual(['s1:m1'])
    expect(stateBox.doc?.completedAt).toBeInstanceOf(Date)
    expect(await isSearchBackfillPending({ backfillStateCollection: stateCol })).toBe(false)
  })
})

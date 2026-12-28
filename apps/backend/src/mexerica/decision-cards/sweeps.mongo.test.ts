// The minute sweeps look for a few decision cards and receipts among every chat of the server.
// Against a real MongoDB they must read about the ones they act on, not the whole collection.
// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'

import { setupAgentIndexes } from '@/lib/agent/db/events'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb, db } from '@/lib/db'
import { useFakeRuntimeRequests } from '@/lib/test/doubles/runtime-request-store'

import { sweepComposerReceipts } from './chat-reply'
import { sweepLateAnswers } from './late-answer'
import { reconcileApprovalWaits } from './reconcile'
import { pruneClosedApprovalCards } from './store'

import type { ApprovalCard } from './store'
import type { AgentConversation } from '@/lib/agent/db/shared'

const TEAM = randomUUID()
const HISTORY = 300
const DAY = 24 * 60 * 60_000
const ago = (days: number) => new Date(Date.now() - days * DAY)

useFakeRuntimeRequests()

/** Documents the server read while `run` ran. */
async function documentsRead(run: () => Promise<unknown>): Promise<number> {
  const scanned = async () =>
    Number((await db().admin().serverStatus()).metrics.queryExecutor.scannedObjects)
  const before = await scanned()

  await run()

  return (await scanned()) - before
}

async function sweep() {
  await reconcileApprovalWaits()
  await pruneClosedApprovalCards()
  await sweepLateAnswers()
  await sweepComposerReceipts()
}

const card = (fields: Partial<ApprovalCard> = {}): ApprovalCard => ({
  waitId: randomUUID(),
  toolCallId: 'call',
  actorUserId: 'person',
  toolName: 'local_exec',
  chatClosable: true,
  askedAt: ago(1),
  status: 'finished',
  resolvedAt: ago(1),
  runtimeReleased: true,
  ...fields,
})
const receipt = (days: number, done?: true) => ({
  actorUserId: 'person',
  messageId: randomUUID(),
  acceptedAt: ago(days),
  ...(done && { done }),
})
const chat = (sessionId: string, fields: Partial<AgentConversation>) => ({
  sessionId: `${TEAM}-${sessionId}`,
  teamId: TEAM,
  userId: 'person',
  title: 'chat',
  createdAt: ago(1),
  lastActiveAt: ago(1),
  ...fields,
})
const load = (sessionId: string) =>
  agentConversations().findOne({ sessionId: `${TEAM}-${sessionId}` })

describe.skipIf(!process.env.TEST_MONGODB_URI)('the minute sweeps of decision cards', () => {
  beforeAll(async () => {
    await connectDb()
    await setupAgentIndexes()
    // Startup does not wait for the sweeps' index builds. Creations on one collection run in turn,
    // so asking for an index that is already there waits for them.
    await agentConversations().createIndex({ sessionId: 1 }, { unique: true })
    await agentConversations().insertMany([
      // The usual chats: no card, emptied lists, or decisions and messages already dealt with.
      ...Array.from({ length: HISTORY }, (_, i) =>
        chat(
          `quiet-${String(i)}`,
          [
            { approvalCards: [card(), card()], composerCardReceipts: [receipt(1, true)] },
            { approvalCards: [], composerCardReceipts: [] },
            {},
          ][i % 3]!,
        ),
      ),
      chat('abandoned', {
        approvalCards: [
          card(),
          card({ status: 'waiting', resolvedAt: undefined, runtimeReleased: undefined }),
        ],
      }),
      chat('expired', {
        approvalCards: [card({ status: 'timed_out', askedAt: ago(9), resolvedAt: ago(8) })],
      }),
      chat('closed', { approvalCards: [card({ askedAt: ago(9), resolvedAt: ago(8) }), card()] }),
      chat('late', { approvalCards: [card({ status: 'answered', delivery: 'pending' })] }),
      chat('unsettled', { composerCardReceipts: [receipt(1, true), receipt(1)] }),
      chat('old-receipt', { composerCardReceipts: [receipt(8, true), receipt(1, true)] }),
    ] as never)
  })
  afterAll(async () => {
    await agentConversations().deleteMany({ teamId: TEAM })
    await closeDb()
  })

  test('act on every row that is due and read few others', async () => {
    const read = await documentsRead(sweep)

    expect((await load('abandoned'))?.approvalCards?.[1]?.status).toBe('finished')
    expect((await load('expired'))?.approvalCards?.[0]?.status).toBe('finished')
    expect((await load('closed'))?.approvalCards).toHaveLength(1)
    expect((await load('late'))?.approvalCards?.[0]?.delivery).toBe('failed')
    expect((await load('unsettled'))?.composerCardReceipts?.every((sent) => sent.done)).toBe(true)
    expect((await load('old-receipt'))?.composerCardReceipts).toHaveLength(1)
    // Six reads that find one chat each, and the writes to those chats.
    expect(read).toBeLessThan(30)
  })

  test('read almost nothing when nothing is due', async () => {
    expect(await documentsRead(sweep)).toBeLessThan(5)
  })
})

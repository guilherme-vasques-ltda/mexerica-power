import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { clearConversationPreviewTurn } from '@/lib/agent/db/conversations-runtime'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { prepareExecutionBoundSteer } from '@/mexerica/connector-provenance-steer'
import { MEXERICA_TEAM_DATA } from '@/mexerica/team-data/registry'

import { beginCompactionTurn, compactionTurnKey } from './active-turn'
import { compactionUnfinished, endHandedOnCompaction } from './handed-on'
import {
  AUTO_COMPACTION_COLLECTION,
  DEFAULT_AUTO_COMPACTION,
  eraseAutoCompaction,
  readAutoCompaction,
  saveAutoCompaction,
} from './settings'

const first = new ObjectId().toHexString()
const second = new ObjectId().toHexString()
const sessionId = new ObjectId().toHexString()

describe.skipIf(!process.env.TEST_MONGODB_URI)('auto-compaction team settings in Mongo', () => {
  beforeAll(connectDb)
  afterAll(async () => {
    await Promise.all([
      eraseAutoCompaction(first),
      eraseAutoCompaction(second),
      agentConversations().deleteOne({ sessionId }),
    ])
    await closeDb()
  })

  test('persists patches under a team and erases only the deleted team', async () => {
    expect(await readAutoCompaction(first)).toEqual(DEFAULT_AUTO_COMPACTION)
    await saveAutoCompaction(first, { compactAtTokens: 500_000 })
    await saveAutoCompaction(first, { enabled: false })
    await saveAutoCompaction(second, { compactAtTokens: 1_000_000 })
    expect(await readAutoCompaction(first)).toEqual({
      enabled: false,
      compactAtTokens: 500_000,
      automatic: false,
    })

    const entry = MEXERICA_TEAM_DATA.find(
      ({ collection }) => collection === AUTO_COMPACTION_COLLECTION,
    )

    expect(entry?.eraseTeam).toBeDefined()
    await entry?.eraseTeam?.(first)
    expect(await readAutoCompaction(first)).toEqual(DEFAULT_AUTO_COMPACTION)
    expect(await readAutoCompaction(second)).toEqual({
      enabled: true,
      compactAtTokens: 1_000_000,
      automatic: false,
    })
  })

  test('restoring the default forgets the saved limit', async () => {
    await eraseAutoCompaction(second)
    // A team that never saved anything restores too.
    expect(await saveAutoCompaction(second, { compactAtTokens: null })).toEqual(
      DEFAULT_AUTO_COMPACTION,
    )
    expect(await saveAutoCompaction(second, { compactAtTokens: 300_000 })).toMatchObject({
      automatic: false,
    })
    await saveAutoCompaction(second, { enabled: false })
    expect(await saveAutoCompaction(second, { enabled: true, compactAtTokens: null })).toEqual(
      DEFAULT_AUTO_COMPACTION,
    )
  })

  test('keeps the last suggestion and disallows steering into a maintenance turn', async () => {
    const suggestion = {
      promptSuggestion: 'What should we do next?',
      promptSuggestionTurn: 'human-turn',
      promptSuggestionId: 'last-suggestion',
    }

    await agentConversations().insertOne({
      sessionId,
      teamId: first,
      userId: 'owner',
      title: 'Fictitious Bot',
      firstMessage: '',
      messageCount: 2,
      createdAt: new Date(),
      lastActiveAt: new Date(),
      claudeCodePreviewContext: {
        ...suggestion,
        activeTurnKey: 'human-turn',
        activeTurnHuman: true,
        ownerRequestId: 'owner-request',
        directTurnNonce: 'old-nonce',
      },
    })

    await expect(beginCompactionTurn(sessionId, second, 'owner', 'wrong-team')).rejects.toThrow()
    await expect(beginCompactionTurn(sessionId, first, 'other', 'wrong-owner')).rejects.toThrow()
    await beginCompactionTurn(sessionId, first, 'owner', 'compact-turn')
    const read = () => agentConversations().findOne({ sessionId })

    expect((await read())?.claudeCodePreviewContext).toEqual({
      ...suggestion,
      activeTurnKey: 'compact-turn',
      activeTurnCompaction: true,
    })
    for (const keepDirectOwnerProvenance of [true, false]) {
      await expect(
        prepareExecutionBoundSteer({
          sessionId,
          expectedTurnKey: 'compact-turn',
          messageId: 'waiting-message',
          keepDirectOwnerProvenance,
        }),
      ).rejects.toThrow()
    }
    expect((await read())?.pendingUnsignedSteers).toBeUndefined()
    await clearConversationPreviewTurn(sessionId, first, 'compact-turn')
    expect((await read())?.claudeCodePreviewContext).toEqual(suggestion)
  })

  test('a compaction stays on record until the replica that carries it on ends it', async () => {
    const key = compactionTurnKey()
    const turn = { conversationId: sessionId, teamId: first, handedOffTurnKey: key }

    for (const handedOff of [true, false]) {
      await beginCompactionTurn(sessionId, first, 'owner', key)
      // A replica that shuts down says so; one that dies leaves the turn active.
      if (handedOff)
        await clearConversationPreviewTurn(sessionId, first, key, { preserveHandoff: true })
      expect(await compactionUnfinished(turn)).toBe(true)
      expect(await compactionUnfinished({ ...turn, teamId: second })).toBe(false)
      await endHandedOnCompaction({ ...turn, handedOffTurnKey: compactionTurnKey() })
      expect(await compactionUnfinished(turn)).toBe(true)
      await endHandedOnCompaction(turn)
      expect(await compactionUnfinished(turn)).toBe(false)
    }
    await beginCompactionTurn(sessionId, first, 'owner', key)
    await clearConversationPreviewTurn(sessionId, first, key)
    expect(await compactionUnfinished(turn)).toBe(false)
  })
})

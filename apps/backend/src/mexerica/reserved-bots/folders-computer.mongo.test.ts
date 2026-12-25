// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb, db } from '@/lib/db'

import { assertFolderSeparate } from './folders'

const team = randomUUID()
const claude = `local_${randomUUID()}_mini`
const codex = `${claude}_codex`
const other = `local_${randomUUID()}_mini`

describe.skipIf(!process.env.TEST_MONGODB_URI)('a reserved Bot’s folder', () => {
  beforeAll(connectDb)
  afterAll(async () => {
    await db().dropDatabase()
    await closeDb()
  })
  test('is kept from every AI of its computer, and not from another computer', async () => {
    const reserved = randomUUID()
    const plain = randomUUID()
    const now = new Date()

    for (const [sessionId, extra] of [
      [
        reserved,
        {
          reservedFromBots: true,
          workspace: { kind: 'folder', path: '/Users/x/keep', runtimeId: codex },
        },
      ],
      [plain, {}],
    ] as const)
      await agentConversations().insertOne({
        sessionId,
        teamId: team,
        userId: 'u',
        createdAt: now,
        lastActiveAt: now,
        ...extra,
      } as never)
    const clash = (runtimeId: string) =>
      assertFolderSeparate(plain, team, '/Users/x/keep/site', runtimeId).then(
        () => 'allowed',
        () => 'refused',
      )

    expect([await clash(codex), await clash(claude), await clash(other)]).toEqual([
      'refused',
      'refused',
      'allowed',
    ])
  })
})

// Runs when TEST_MONGODB_URI is set, on a replica set (change streams need one).
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb, db, mongo } from '@/lib/db'
import { boardFolders } from '@/models/board-folders'
import { boards } from '@/models/boards'

import { onBoardChange } from './board-changes'
import { onBoardFolderChange } from './board-folder-changes'
import { onConversationChange } from './conversation-changes'
import { agentConversations } from './db/shared'
import { CHANGE_WAIT_MS } from './team-change-watcher'

import type { Collection } from 'mongodb'

const teamId = 'change-wait-team'
const watched = () => [boards(), boardFolders(), agentConversations()] as unknown as Collection[]

/** Each stream read that Mongo holds open now: its cursor and how long it may wait. */
async function openReads() {
  const reads = await mongo
    .db('admin')
    .aggregate<{ command: { getMore: bigint; maxTimeMS?: number } }>([
      { $currentOp: {} },
      { $match: { op: 'getmore', ns: new RegExp(`^${db().databaseName}\\.`) } },
    ])
    .toArray()

  return new Map(reads.map(({ command }) => [String(command.getMore), command.maxTimeMS]))
}

async function until(done: () => boolean | Promise<boolean>, ms: number) {
  const end = Date.now() + ms

  while (!(await done()) && Date.now() < end) await Bun.sleep(10)
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('the change streams', () => {
  beforeAll(async () => {
    if (!process.env.MONGODB_DB?.includes('test')) throw new Error('Set MONGODB_DB to a test name')
    await connectDb()
  })
  afterAll(async () => {
    for (const collection of watched()) await collection.deleteMany({ teamId })
    await closeDb()
  })

  test('hold one long read each while idle, hear a change at once, and close at once', async () => {
    // Mongo keeps the reads of a client that left, such as an earlier run, until their wait ends.
    const earlier = await openReads()
    let waits: (number | undefined)[] = []
    let heard = 0
    const hear = () => {
      heard += 1
    }
    const stop = [onBoardChange, onBoardFolderChange, onConversationChange].map((on) =>
      on(teamId, hear),
    )

    await until(async () => {
      waits = [...(await openReads())].flatMap(([cursor, ms]) => (earlier.has(cursor) ? [] : [ms]))

      return waits.length === watched().length
    }, 5000)
    expect(waits).toEqual(watched().map(() => CHANGE_WAIT_MS))

    for (const collection of watched()) {
      const _id = new ObjectId()

      heard = 0
      await collection.insertOne({ _id, teamId, sessionId: _id.toHexString() })
      await until(() => heard > 0, CHANGE_WAIT_MS / 5)
      expect(heard).toBe(1)
    }

    // Nobody listens any more, so the streams this close ends are not opened again.
    for (const off of stop) off()
    const closing = Date.now()

    await closeDb()
    expect(Date.now() - closing).toBeLessThan(CHANGE_WAIT_MS / 5)
    await connectDb()
  })
})

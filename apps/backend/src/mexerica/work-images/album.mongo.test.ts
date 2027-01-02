import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { removeTestTeam, seedActiveTeam } from '@/lib/test/team-membership-fixture'
import { agentConversations } from '@/lib/agent/db'
import { closeDb, connectDb } from '@/lib/db'
import { fileTransferGroups, fileTransferItems } from '@/models'

import { workImageAlbum } from './album'

import type { FileTransferGroup, FileTransferItem } from '@/models'

const team = new ObjectId()
const otherTeam = new ObjectId()
const owner = new ObjectId().toHexString()
const work = 'work-' + crypto.randomUUID()
const child = 'child-' + crypto.randomUUID()
const grandchild = 'grandchild-' + crypto.randomUUID()
const otherOwner = new ObjectId().toHexString()
const anotherTeamsChild = 'foreign-team-' + crypto.randomUUID()
const privateChild = 'private-' + crypto.randomUUID()
const now = new Date()
const expiresAt = new Date(now.getTime() + 60_000)

async function deliver(
  sessionId: string,
  name: string,
  options: Partial<FileTransferGroup & FileTransferItem> = {},
) {
  const id = new ObjectId()
  const teamId = options.teamId ?? team
  const row = {
    teamId,
    createdAt: now,
    expiresAt: options.expiresAt ?? expiresAt,
    storageProvider: 'test',
    status: 'ready' as const,
  }

  await fileTransferGroups().insertOne({
    ...row,
    _id: id,
    userId: owner,
    sessionId,
    direction: options.direction ?? 'download',
  })
  await fileTransferItems().insertOne({
    ...row,
    _id: new ObjectId(),
    groupId: id,
    fileName: name,
    declaredSize: 1,
    contentType: options.contentType ?? 'image/png',
    bucket: 'test',
    region: 'test',
    objectKey: name,
    ...options,
  })
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('Work image album', () => {
  beforeAll(async () => {
    await connectDb()
    await seedActiveTeam(team.toHexString(), owner, otherOwner)
    const row = {
      userId: owner,
      teamId: team.toHexString(),
      firstMessage: '',
      messageCount: 0,
      createdAt: now,
      lastActiveAt: now,
    }

    await agentConversations().insertMany([
      { ...row, title: 'Parent', sessionId: work },
      { ...row, title: 'Direct child', sessionId: child, parentSessionId: work },
      { ...row, title: 'Grandchild', sessionId: grandchild, parentSessionId: child },
      {
        ...row,
        title: 'Foreign',
        sessionId: anotherTeamsChild,
        teamId: otherTeam.toHexString(),
        parentSessionId: work,
      },
      {
        ...row,
        title: 'Private',
        sessionId: privateChild,
        userId: otherOwner,
        parentSessionId: work,
      },
    ])
    await Promise.all([
      ...Array.from({ length: 25 }, (_, i) =>
        deliver(i % 2 ? work : child, `valid-${String(i)}.png`),
      ),
      deliver(grandchild, 'grandchild.png'),
      deliver(anotherTeamsChild, 'foreign.png', { teamId: otherTeam }),
      deliver(privateChild, 'private.png'),
      deliver(work, 'expired.png', { expiresAt: new Date(now.getTime() - 60_000) }),
      deliver(work, 'read-only.png', { direction: 'upload' }),
      deliver(work, 'missing.png', { status: 'pending' }),
      deliver(work, 'deleted.png', { deliveredAt: now }),
      deliver(work, 'not-image.txt', { contentType: 'text/plain' }),
    ])
  })

  afterAll(async () => {
    const teams = [team, otherTeam]

    await Promise.all([
      agentConversations().deleteMany({ teamId: { $in: teams.map((id) => id.toHexString()) } }),
      fileTransferGroups().deleteMany({ teamId: { $in: teams } }),
      fileTransferItems().deleteMany({ teamId: { $in: teams } }),
    ])
    await removeTestTeam(team.toHexString())
    await closeDb()
  })

  test('includes only confirmed parent and child image deliveries, with stable pages even at one timestamp', async () => {
    const teamId = team.toHexString()
    const first = await workImageAlbum(teamId, owner, work)

    expect(first.images).toHaveLength(24)
    expect(first.next).not.toBeNull()
    const [time, cursor] = first.next!.split('.')
    const second = await workImageAlbum(teamId, owner, work, {
      at: new Date(Number(time)),
      id: new ObjectId(cursor),
    })
    const images = [...first.images, ...second.images]

    expect(second.next).toBeNull()
    expect(images).toHaveLength(25)
    expect(new Set(images.map((image) => image.id)).size).toBe(25)
    expect(images.every(({ fileName }) => fileName.startsWith('valid-'))).toBe(true)
    expect(new Set(images.map(({ source }) => source))).toEqual(new Set(['Parent', 'Direct child']))
    await expect(workImageAlbum(teamId, otherOwner, work)).rejects.toThrow('Work not found')
    await expect(workImageAlbum(otherTeam.toHexString(), owner, work)).rejects.toThrow(
      'Work not found',
    )
  })
})

import { beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useStorage } from '@/lib/test/doubles/storage'

import type * as dbActual from '@/lib/db'

type Doc = Record<string, unknown>

const teamId = new ObjectId()
const groupId = new ObjectId()
let group: Doc

useDb({
  db: (() => ({
    collection: (name: string) => ({
      findOne: async (filter: { teamId: ObjectId }) =>
        filter.teamId.equals(teamId) ? group : null,
      find: () => ({ toArray: async () => (name === 'file_transfer_items' ? [] : [group]) }),
    }),
  })) as unknown as typeof dbActual.db,
})

useStorage({ getStorageProvider: () => ({ id: 'test' }) as never })
let member = true

useIdentity({
  getTeamMembership: async () => (member ? ({ role: 'member' } as never) : null),
})

const { fileTransfersRoutes } = await import('@/routes/file-transfers')
const { resolveDownloads } = await import('@/lib/file-transfer/service')

beforeEach(() => {
  member = true
  group = {
    _id: groupId,
    teamId,
    userId: 'owner',
    sessionId: 'conv-1',
    direction: 'download',
    status: 'ready',
    createdAt: new Date(),
    expiresAt: new Date(Date.now() + 60_000),
  }
})

// An option's picture has no route of its own: it is read, cropped or not, as the whole file.
describe('reading the picture of an option', () => {
  const read = (userId: string, sessionId?: string, team = teamId) =>
    resolveDownloads({ teamId: team, userId, sessionId }, groupId.toHexString())

  test('its owner reads it, from the app and from the conversation', async () => {
    expect((await read('owner')).groupId).toBe(groupId.toHexString())
    expect((await read('owner', 'conv-1')).groupId).toBe(groupId.toHexString())
  })

  test('another member or another conversation is refused', async () => {
    await expect(read('teammate')).rejects.toMatchObject({ status: 403 })
    await expect(read('owner', 'conv-2')).rejects.toMatchObject({ status: 403 })
    await expect(read('owner', undefined, new ObjectId())).rejects.toMatchObject({ status: 404 })
  })

  test('a member who lost access to the team is refused', async () => {
    const app = new Hono<{ Variables: { userId: string } }>()
      .use('*', async (c, next) => {
        c.set('userId', 'owner')
        await next()
      })
      .route('/teams/:teamId/file-transfers', fileTransfersRoutes)

    app.onError((error, c) => c.json({}, error instanceof AppError ? (error.status as 403) : 500))
    const path = `/teams/${teamId.toHexString()}/file-transfers/${groupId.toHexString()}/download`

    expect((await app.request(path)).status).toBe(200)
    member = false
    expect((await app.request(path)).status).toBe(403)
  })

  test('an expired picture answers as expired', async () => {
    group.expiresAt = new Date(0)
    await expect(read('owner')).rejects.toMatchObject({ status: 410, code: 'transfer_expired' })
  })
})

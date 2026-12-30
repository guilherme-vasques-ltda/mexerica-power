import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Collection, ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { teams, users } from '@/lib/identity/shared'

import { storageContext } from '../bot-storage/context'
import { createPendingFile, ensureSpace, receiveFile } from '../bot-storage/files'
import { LocalDiskProvider } from '../bot-storage/providers/local'
import { storageFiles, storageSpaces, storageUsage } from '../bot-storage/store'
import { actorFor } from '../drive/access'
import { changeFor, createFor, readFor } from '../drive/service'
import { documents } from '../drive/storage'

import { DRIVE_TEAM_DATA } from './drive-data'
import { eraseAccountStorage, eraseTeamStorage } from './storage-data'

import type { BotStorageContext } from '../bot-storage/files'

const team = new ObjectId()
const owner = new ObjectId()
const editor = new ObjectId()
const teamId = team.toHexString()
const userId = owner.toHexString()
const editorId = editor.toHexString()
const original = config.mexericaBotStorage
let root = ''
let ctx: BotStorageContext
const input = { scope: 'personal', title: 'Private', content: 'bytes', folder: '', template: false }
const create = async (scope = 'personal') =>
  createFor(ctx, await actorFor(teamId, userId), { ...input, scope })
const change = async (id: string, user: string, action: unknown) =>
  changeFor(ctx, await actorFor(teamId, user), id, { version: 1, change: action })

// This suite uses real disk bytes and Mongo transactions, never the default database.
describe.skipIf(!process.env.TEST_MONGODB_URI)('Drive erasure on MongoDB', () => {
  beforeAll(async () => {
    if (
      config.mongoUri !== process.env.TEST_MONGODB_URI ||
      !/^nuphos_test(?:_|$)/u.test(config.mongoDb)
    )
      throw new Error('Use an isolated nuphos_test database')
    await connectDb()
    root = await mkdtemp(join(tmpdir(), 'drive-erasure-'))
    const at = new Date()

    await users().insertMany(
      [owner, editor].map((_id) => ({
        _id,
        name: String(_id),
        username: String(_id),
        email: `${String(_id)}@example.invalid`,
        language: 'en',
        avatarURL: '',
        createdAt: at,
        updatedAt: at,
      })),
    )
    await teams().insertOne({
      _id: team,
      name: 'Drive erasure',
      avatarUrl: '',
      ownerID: owner,
      contactEmails: [],
      createdAt: at,
      updatedAt: at,
      members: [
        { userId: owner, role: 'ADMINISTRATOR', joinedAt: at },
        { userId: editor, role: 'EDITOR', joinedAt: at },
      ],
    })
  })
  beforeEach(() => {
    config.mexericaBotStorage = {
      ...original,
      enabled: true,
      shared: true,
      dir: root,
      maxFileBytes: 1024,
      freeBytes: null,
      device: false,
      managed: null,
      s3: false,
      // Revisions on the server's disk, as a self-hosted server may ask (MEP-427).
      driveServerDisk: true,
    }
    ctx = storageContext()
  })
  afterEach(async () => {
    config.mexericaBotStorage = original
    await agentConversations().deleteMany({ teamId })
    await documents().deleteMany({ teamId })
    await storageFiles().deleteMany({ teamId })
    await storageSpaces().deleteMany({ teamId })
    await storageUsage().deleteMany({ _id: { $in: [userId, editorId] } })
  })
  afterAll(async () => {
    if (!root) return
    await teams().deleteOne({ _id: team })
    await users().deleteMany({ _id: { $in: [owner, editor] } })
    await closeDb()
    await rm(root, { recursive: true, force: true })
  })

  test('explicit team erasure removes hidden revision bytes and refunds once', async () => {
    const doc = await create()

    await change(doc.id, userId, {
      action: 'edit',
      title: 'Second',
      content: 'second',
      folder: '',
      template: false,
    })
    const files = await storageFiles().find({ teamId }).toArray()

    await DRIVE_TEAM_DATA.eraseTeam!(teamId)
    await DRIVE_TEAM_DATA.eraseTeam!(teamId)
    expect(await documents().countDocuments({ teamId })).toBe(0)
    expect(await storageSpaces().countDocuments({ teamId })).toBe(0)
    expect(await storageFiles().countDocuments({ teamId })).toBe(0)
    for (const file of files) expect(await ctx.provider.read(file.objectKey)).toBeNull()
    expect(await storageUsage().findOne({ _id: userId })).toMatchObject({ bytes: 0, reserved: 0 })
  })

  test('account erasure removes its private bytes and empty spaces', async () => {
    await create()
    const file = await storageFiles().findOne({ teamId })

    await DRIVE_TEAM_DATA.eraseAccount!(userId)
    await eraseAccountStorage(userId)
    expect(await documents().countDocuments({ teamId })).toBe(0)
    expect(await storageSpaces().countDocuments({ teamId })).toBe(0)
    expect(await storageFiles().countDocuments({ teamId })).toBe(0)
    expect(await ctx.provider.read(file!.objectKey)).toBeNull()
    expect(await storageUsage().findOne({ _id: userId })).toMatchObject({ bytes: 0, reserved: 0 })
  })

  test('a departing collaborator is anonymized without removing shared document bytes', async () => {
    const doc = await create()

    await change(doc.id, userId, {
      action: 'share',
      expectedSequence: 1,
      grants: [{ kind: 'user', id: editorId, role: 'editor' }],
    })
    await change(doc.id, editorId, {
      action: 'edit',
      title: 'Shared',
      content: 'kept',
      folder: '',
      template: false,
    })
    await DRIVE_TEAM_DATA.eraseAccount!(editorId)
    await eraseAccountStorage(editorId)

    expect(await storageFiles().countDocuments({ teamId, 'createdBy.userId': editorId })).toBe(0)
    expect(await readFor(ctx, await actorFor(teamId, userId), doc.id)).toMatchObject({
      content: 'kept',
    })
    expect(await documents().findOne({ _id: doc.id })).toMatchObject({
      head: { author: '' },
      grants: [],
    })
    expect(await storageFiles().countDocuments({ teamId })).toBe(2)
  })

  test("an erased person's comment text goes, the others' comments and the document stay", async () => {
    const doc = await create('team')

    await changeFor(ctx, await actorFor(teamId, editorId), doc.id, {
      version: 1,
      change: { action: 'comment', text: 'from the editor' },
    })
    await changeFor(ctx, await actorFor(teamId, userId), doc.id, {
      version: 1,
      change: { action: 'comment', text: 'from the owner' },
    })
    const theirs = await storageFiles().findOne({
      teamId,
      'origin.comment': true,
      'createdBy.userId': editorId,
    })

    await DRIVE_TEAM_DATA.eraseAccount!(editorId)
    expect(await ctx.provider.read(theirs!.objectKey)).toBeNull()
    expect(await storageFiles().countDocuments({ _id: theirs!._id })).toBe(0)
    expect((await readFor(ctx, await actorFor(teamId, userId), doc.id)).comments).toMatchObject([
      { author: userId, text: 'from the owner' },
    ])
  })

  test('whoever accepted a request leaves no id on it when their account is erased', async () => {
    const doc = await create('team')
    const request = {
      id: 'request',
      author: 'external',
      external: 'accepted' as const,
      version: 1,
      createdAt: '2026-01-01T00:00:00.000Z',
    }

    await documents().updateOne(
      { _id: doc.id },
      { $set: { comments: [{ ...request, adjustment: { ownerId: editorId, prepared: false } }] } },
    )
    await DRIVE_TEAM_DATA.eraseAccount!(editorId)
    expect((await documents().findOne({ _id: doc.id }))!.comments).toEqual([
      { ...request, adjustment: { ownerId: '', prepared: false } },
    ])
  })

  test('team and channel transfers move retained bytes on erasure without a new edit', async () => {
    const doc = await create('team')
    const ref = 'handoff-group'

    await agentConversations().insertOne({
      sessionId: ref,
      kind: 'channel',
      teamId,
      userId,
      title: 'Group',
      firstMessage: '',
      generalAccess: 'view',
      messageCount: 0,
      createdAt: new Date(),
      lastActiveAt: new Date(),
    })
    const group = await createFor(ctx, await actorFor(teamId, userId), {
      ...input,
      scope: 'group',
      ref,
    })

    try {
      await teams().updateOne({ _id: team }, { $set: { ownerID: editor } })
      await agentConversations().updateOne(
        { teamId, sessionId: ref },
        { $set: { userId: editorId } },
      )
      await eraseAccountStorage(userId)
      await eraseAccountStorage(userId)
      expect(await storageUsage().findOne({ _id: editorId })).toMatchObject({
        bytes: 10,
        reserved: 0,
      })
      const actor = await actorFor(teamId, editorId)

      for (const id of [doc.id, group.id]) {
        expect((await readFor(ctx, actor, id)).content).toBe('bytes')
        expect(await storageSpaces().findOne({ teamId, ref: id })).toMatchObject({
          payerUserId: editorId,
        })
      }
    } finally {
      await teams().updateOne({ _id: team }, { $set: { ownerID: owner } })
    }
  })

  test('retained team documents defer their payer erasure and keep all bytes', async () => {
    const doc = await create('team')

    await expect(DRIVE_TEAM_DATA.eraseAccount!(userId)).rejects.toThrow('storage still holds')
    expect(await storageFiles().countDocuments({ teamId, trashedAt: { $exists: true } })).toBe(0)
    expect(await readFor(ctx, await actorFor(teamId, editorId), doc.id)).toMatchObject({
      content: 'bytes',
    })
  })

  test('bot documents are removed while group documents defer their payer', async () => {
    const at = new Date()
    const common = {
      teamId,
      userId,
      title: 'Chat',
      firstMessage: '',
      messageCount: 0,
      createdAt: at,
      lastActiveAt: at,
    }

    await agentConversations().insertMany([
      { ...common, sessionId: 'private-bot', avatar: 'bot', generalAccess: 'none' },
      { ...common, sessionId: 'retained-group', kind: 'channel', generalAccess: 'view' },
    ])
    const actor = await actorFor(teamId, userId)
    const bot = await createFor(ctx, actor, { ...input, scope: 'bot', ref: 'private-bot' })
    const group = await createFor(ctx, actor, { ...input, scope: 'group', ref: 'retained-group' })

    await expect(eraseAccountStorage(userId)).rejects.toThrow('storage still holds')
    expect(await documents().findOne({ _id: bot.id })).toBeNull()
    expect(await storageFiles().countDocuments({ folder: bot.id })).toBe(0)
    expect(await documents().findOne({ _id: group.id })).toMatchObject({
      ownerId: '',
      head: { author: '' },
    })
    expect(await storageFiles().findOne({ folder: group.id })).not.toHaveProperty('trashedAt')
  })

  test('legacy payer-based spaces keep shared bytes and can be handed off', async () => {
    const privateDoc = await create()
    const shared = await create('team')
    const files = await storageFiles().find({ teamId }).toArray()
    const legacy = await ensureSpace({ teamId, kind: 'document', ref: userId, payerUserId: userId })

    // Model old documents sharing a payer-based space, even after new writes use document ids.
    await storageFiles().updateMany({ teamId }, { $set: { spaceId: legacy._id } })
    await storageSpaces().deleteMany({ teamId, _id: { $ne: legacy._id } })

    await expect(eraseAccountStorage(userId)).rejects.toThrow('storage still holds')
    expect(await documents().findOne({ _id: privateDoc.id })).toBeNull()
    expect(await documents().findOne({ _id: shared.id })).not.toBeNull()
    expect(await storageUsage().findOne({ _id: userId })).toMatchObject({ bytes: 5 })
    await ensureSpace({ teamId, kind: 'document', ref: userId, payerUserId: editorId })
    await eraseAccountStorage(userId)
    expect(await storageUsage().findOne({ _id: userId })).toMatchObject({ bytes: 0 })
    expect(await storageUsage().findOne({ _id: editorId })).toMatchObject({ bytes: 5 })
    expect(
      await ctx.provider.read(files.find((f) => f.folder === shared.id)!.objectKey),
    ).not.toBeNull()
  })

  test('an upload racing empty-space deletion preserves the space revision and blocks erasure', async () => {
    await create()
    const space = await storageSpaces().findOne({ teamId })
    // eslint-disable-next-line @typescript-eslint/unbound-method -- forwarded below with the intercepted receiver.
    const deleteOne = Collection.prototype.deleteOne
    let raced = false
    const deletion = spyOn(Collection.prototype, 'deleteOne').mockImplementation(async function (
      this: Collection,
      ...args
    ) {
      if (this.collectionName === 'mexerica_storage_spaces' && !raced) {
        raced = true
        await createPendingFile(ctx, space!, {
          folder: '',
          name: 'late.txt',
          size: 4,
          contentType: 'text/plain',
          origin: { kind: 'upload' },
          createdBy: { userId },
        })
      }

      return deleteOne.apply(this, args)
    })

    try {
      await expect(eraseAccountStorage(userId)).rejects.toThrow('storage still holds')
    } finally {
      deletion.mockRestore()
    }
    expect(raced).toBe(true)
    expect(await storageSpaces().findOne({ _id: space!._id })).not.toBeNull()
    expect(await storageUsage().findOne({ _id: userId })).toMatchObject({ bytes: 0, reserved: 4 })
  })

  test('a failed removal preserves metadata and bytes for an idempotent retry', async () => {
    const doc = await create()
    const file = await storageFiles().findOne({ teamId })
    const remove = spyOn(LocalDiskProvider.prototype, 'remove').mockRejectedValueOnce(
      new Error('temporary removal failure'),
    )

    try {
      await expect(eraseAccountStorage(userId)).rejects.toThrow('temporary removal failure')
      expect(await documents().findOne({ _id: doc.id })).toMatchObject({ ownerId: userId })
      expect(await storageFiles().findOne({ _id: file!._id })).not.toHaveProperty('purgingAt')
      expect(await ctx.provider.read(file!.objectKey)).not.toBeNull()
      expect(await storageUsage().findOne({ _id: userId })).toMatchObject({ bytes: 5 })
    } finally {
      remove.mockRestore()
    }
    await eraseAccountStorage(userId)
    await eraseAccountStorage(userId)
    expect(await ctx.provider.read(file!.objectKey)).toBeNull()
    expect(await storageUsage().findOne({ _id: userId })).toMatchObject({ bytes: 0, reserved: 0 })
  })

  test('concurrent erasers claim a revision once and refund once', async () => {
    await create()
    // eslint-disable-next-line @typescript-eslint/unbound-method -- forwarded below with the intercepted receiver.
    const removeBytes = LocalDiskProvider.prototype.remove
    let calls = 0
    const remove = spyOn(LocalDiskProvider.prototype, 'remove').mockImplementation(async function (
      this: LocalDiskProvider,
      key,
    ) {
      calls++
      await expect(eraseTeamStorage(teamId)).rejects.toThrow('already being deleted')

      return removeBytes.call(this, key)
    })

    try {
      await eraseTeamStorage(teamId)
    } finally {
      remove.mockRestore()
    }
    await eraseTeamStorage(teamId)
    expect(calls).toBe(1)
    expect(await storageUsage().findOne({ _id: userId })).toMatchObject({ bytes: 0, reserved: 0 })
  })

  test('erasure defers an active upload and fences its attempted attachment', async () => {
    const doc = await create()
    const write = ctx.provider.write.bind(ctx.provider)

    ctx.provider.write = async (...args) => {
      const result = await write(...args)

      await expect(eraseAccountStorage(userId)).rejects.toThrow('already being deleted')
      expect(await documents().findOne({ _id: doc.id })).not.toBeNull()

      return result
    }
    await expect(
      change(doc.id, userId, {
        action: 'edit',
        title: 'Racing',
        content: 'late',
        folder: '',
        template: false,
      }),
    ).rejects.toThrow()
    await eraseAccountStorage(userId)
    expect(await documents().countDocuments({ teamId })).toBe(0)
    expect(await storageFiles().countDocuments({ teamId })).toBe(0)
    expect(await storageUsage().findOne({ _id: userId })).toMatchObject({ bytes: 0, reserved: 0 })
  })

  test('ordinary storage files still block explicit erasure', async () => {
    const space = await ensureSpace({ teamId, kind: 'bot', ref: 'ordinary', payerUserId: userId })
    const file = await createPendingFile(ctx, space, {
      folder: '',
      name: 'ordinary.txt',
      size: 4,
      contentType: 'text/plain',
      origin: { kind: 'upload' },
      createdBy: { userId },
    })

    await receiveFile(ctx, file._id, new Blob(['keep']).stream())
    await expect(eraseTeamStorage(teamId)).rejects.toThrow('stored files are left')
    await expect(eraseAccountStorage(userId)).rejects.toThrow('storage still holds')
    expect(await ctx.provider.read(file.objectKey)).not.toBeNull()
    expect(await storageFiles().findOne({ _id: file._id })).not.toHaveProperty('trashedAt')
  })
})

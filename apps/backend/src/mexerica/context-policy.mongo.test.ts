import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb, db } from '@/lib/db'

import { contextPolicy, savePolicy } from './context-policy'
import { listInstructions } from '@/lib/instructions/service'
import { memoryAllowed, settings, updatePreferences } from './memory-control/settings'

describe.skipIf(!process.env.TEST_MONGODB_URI)('context settings', () => {
  const id = new ObjectId()
  const teamId = id.toHexString()
  const admin = { teamId, userId: new ObjectId().toHexString(), role: 'ADMINISTRATOR' as const }
  const editor = { teamId, userId: new ObjectId().toHexString(), role: 'EDITOR' as const }

  beforeAll(async () => {
    await connectDb()
    await db()
      .collection('teams')
      .insertOne({
        _id: id,
        members: [admin, editor].map(({ role, userId }) => ({
          userId: new ObjectId(userId),
          role,
        })),
      })
  })
  afterAll(async () => {
    await settings().deleteMany({ teamId })
    await db().collection('teams').deleteOne({ _id: id })
    await closeDb()
  })

  test('team memory pause preserves personal preferences and existing records', async () => {
    const change = { field: 'memory' as const, enabled: false }

    await expect(savePolicy(editor, change)).rejects.toMatchObject({ status: 403 })
    await expect(savePolicy({ ...editor, role: 'ADMINISTRATOR' }, change)).rejects.toMatchObject({
      status: 403,
    })
    await updatePreferences({ userId: editor.userId, teamId }, { revision: 0, paused: true })
    await savePolicy(admin, change)
    expect(await memoryAllowed(admin.userId, teamId, 'task')).toBe(false)
    await savePolicy(admin, { ...change, enabled: true })
    expect(await memoryAllowed(admin.userId, teamId, 'task')).toBe(true)
    expect(await memoryAllowed(editor.userId, teamId, 'task')).toBe(false)
  })

  test('a member changes only their own snippets', async () => {
    await savePolicy(editor, { field: 'personalInstructions', enabled: false })
    expect((await contextPolicy(teamId, admin.userId)).personalInstructions).toBe(true)
    expect((await contextPolicy(teamId, editor.userId)).personalInstructions).toBe(false)
    await savePolicy(admin, { field: 'teamInstructions', enabled: false })
    expect((await contextPolicy(teamId, editor.userId)).teamInstructions).toBe(false)
    expect((await listInstructions(admin)).off).toEqual({ team: true, personal: true })
    await savePolicy(admin, { field: 'teamInstructions', enabled: true })
    expect((await listInstructions(admin)).off).toEqual({ team: false, personal: false })
    expect((await listInstructions(editor)).off).toEqual({ team: false, personal: true })
  })
})

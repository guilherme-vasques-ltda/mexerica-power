import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db, mongo } from '@/lib/db'
import { createUserSession, findLiveSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'

import { confirmDefaultModelRead, readTeamDefaultModel, saveTeamDefaultModel } from './store'

import type { CommandStartedEvent } from 'mongodb'

const previousDb = config.mongoDb
const previousMonitor = mongo.options.monitorCommands
const choice = { runtimeId: 'example', model: 'sample' }

async function fixture() {
  const user = new ObjectId()
  const team = new ObjectId()
  const userId = user.toHexString()
  const at = new Date()
  const controller = new AbortController()

  await users().insertOne({
    _id: user,
    email: `${userId}@example.invalid`,
    username: userId,
    name: 'Example',
    avatarURL: '',
    language: 'en',
    createdAt: at,
    updatedAt: at,
  })
  await teams().insertOne({
    _id: team,
    ownerID: new ObjectId(),
    name: 'Example',
    avatarUrl: '',
    contactEmails: [],
    members: [{ userId: user, role: 'ADMINISTRATOR', joinedAt: at }],
    createdAt: at,
    updatedAt: at,
  })
  const login = await findLiveSession(await createUserSession(userId), false)
  const actor = { userId, sessionId: login!._id.toHexString(), signal: controller.signal }

  return { actor, controller, user, team, teamId: team.toHexString(), session: login!._id }
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('default model writes on a replica set', () => {
  beforeAll(async () => {
    config.mongoDb = `test_default_model_${new ObjectId().toHexString()}`
    mongo.options.monitorCommands = true
    await connectDb()
  })
  afterAll(async () => {
    await db().dropDatabase()
    await closeDb()
    config.mongoDb = previousDb
    mongo.options.monitorCommands = previousMonitor
  })

  test('a personal session can save and clear but cannot stand in for another session owner', async () => {
    const { actor, teamId } = await fixture()
    const other = await fixture()

    await saveTeamDefaultModel(teamId, choice, actor)
    const mismatch = { ...actor, sessionId: other.actor.sessionId }

    await expect(saveTeamDefaultModel(teamId, null, mismatch)).rejects.toThrow()
    await expect(confirmDefaultModelRead(teamId, mismatch)).rejects.toThrow()
    expect(await readTeamDefaultModel(teamId)).toEqual(choice)
    await saveTeamDefaultModel(teamId, null, actor)
    expect(await readTeamDefaultModel(teamId)).toBeNull()
  })

  test.each(['session', 'role'])(
    'a concurrent %s withdrawal wins over a stale snapshot',
    async (target) => {
      const { actor, teamId, team, session } = await fixture()

      await saveTeamDefaultModel(teamId, choice, actor)
      const withdrawal = mongo.startSession()
      const started = Promise.withResolvers<void>()
      const observe = ({ commandName, command }: CommandStartedEvent) => {
        if (commandName === 'findAndModify' && command.findAndModify === 'user_sessions')
          started.resolve()
      }

      try {
        withdrawal.startTransaction()
        if (target === 'session')
          await userSessions().deleteOne({ _id: session }, { session: withdrawal })
        else
          await teams().updateOne(
            { _id: team },
            { $set: { 'members.0.role': 'EDITOR' } },
            { session: withdrawal },
          )
        mongo.on('commandStarted', observe)
        const pending = saveTeamDefaultModel(
          teamId,
          target === 'role' ? null : { ...choice, model: 'new' },
          actor,
        )

        await started.promise
        await withdrawal.commitTransaction()
        await expect(pending).rejects.toThrow()
        expect(await readTeamDefaultModel(teamId)).toEqual(choice)
      } finally {
        mongo.off('commandStarted', observe)
        await withdrawal.endSession()
      }
    },
  )

  test.each(['revoked', 'expired', 'disabled', 'invalidated', 'demoted', 'removed'])(
    'the current authorization controls both persistence operations: %s',
    async (change) => {
      const { actor, teamId, user, team, session } = await fixture()

      await saveTeamDefaultModel(teamId, choice, actor)
      expect(await readTeamDefaultModel(teamId)).toEqual(choice)
      await confirmDefaultModelRead(teamId, actor)
      if (change === 'revoked') await userSessions().deleteOne({ _id: session })
      if (change === 'expired')
        await userSessions().updateOne({ _id: session }, { $set: { expiresAt: new Date(0) } })
      if (change === 'disabled')
        await users().updateOne({ _id: user }, { $set: { deletedAt: new Date() } })
      if (change === 'invalidated')
        await users().updateOne(
          { _id: user },
          { $set: { sessionsInvalidBefore: Math.floor(Date.now() / 1000) + 60 } },
        )
      if (change === 'demoted')
        await teams().updateOne({ _id: team }, { $set: { 'members.0.role': 'EDITOR' } })
      if (change === 'removed')
        await teams().updateOne({ _id: team }, { $set: { 'members.0.deletedAt': new Date() } })
      if (change !== 'demoted')
        await expect(confirmDefaultModelRead(teamId, actor)).rejects.toThrow()
      for (const next of [null, { ...choice, model: 'another' }]) {
        await expect(saveTeamDefaultModel(teamId, next, actor)).rejects.toThrow()
        expect(await readTeamDefaultModel(teamId)).toEqual(choice)
      }
    },
  )

  test.each(['update', 'delete'])(
    'the %s and all three authorization writes roll back together',
    async (operation) => {
      const { actor, controller, teamId } = await fixture()

      await saveTeamDefaultModel(teamId, choice, actor)
      const writes: string[] = []
      const observe = ({ commandName, command }: CommandStartedEvent) => {
        if (command.autocommit !== false) return
        const collection: unknown = command[commandName]

        if (
          typeof collection !== 'string' ||
          !['update', 'delete', 'findAndModify'].includes(commandName)
        )
          return
        writes.push(collection)
        if (collection === 'mexerica_team_default_models' && commandName === operation)
          controller.abort()
      }

      mongo.on('commandStarted', observe)
      try {
        const next = operation === 'delete' ? null : { ...choice, model: 'another' }

        await expect(saveTeamDefaultModel(teamId, next, actor)).rejects.toThrow()
      } finally {
        mongo.off('commandStarted', observe)
      }
      expect(writes).toEqual(['user_sessions', 'users', 'teams', 'mexerica_team_default_models'])
      expect(await readTeamDefaultModel(teamId)).toEqual(choice)
    },
  )
})

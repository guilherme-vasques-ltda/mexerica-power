import { expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { agentTriggers, setupTriggerIndexes } from '@/lib/agent/trigger-db'
import { closeDb, connectDb } from '@/lib/db'
import { useTriggerScheduler } from '@/lib/test/doubles/trigger-scheduler'
import { removeAccess, seedTeam } from '@/mexerica/workflows/access-test-support'

const scheduled: string[] = []

useTriggerScheduler({
  scheduleCronTrigger: (id) => {
    scheduled.push(id)

    return Promise.resolve()
  },
})
const { createTrigger } = await import('@/lib/agent/trigger-service')
const { routineAgendaModule } = await import('./tools')

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'concurrent confirmations schedule once and only the agenda routine can read its private Bot',
  async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated test database')
    const teamId = new ObjectId().toHexString()
    const userId = new ObjectId().toHexString()
    const sessionId = `agenda-private-${userId}`
    const dedupeKey = `agenda-preview:${userId.padEnd(64, 'c')}`

    await connectDb()
    try {
      await seedTeam(teamId, [userId])
      await setupTriggerIndexes()
      const now = new Date()

      await agentConversations().insertOne({
        sessionId,
        userId,
        teamId,
        title: 'Private agenda Bot',
        firstMessage: 'Hello',
        messageCount: 0,
        generalAccess: 'none',
        avatar: 'fixture',
        metadata: { source: 'app' },
        createdAt: now,
        lastActiveAt: now,
      })
      const scope = {
        userId,
        teamId,
        sessionId,
        turnKey: 'active',
        locale: 'pt-BR',
        turnOrigin: 'trigger' as const,
        bergaRole: 'specialist' as const,
      }
      const read = () => routineAgendaModule().handlers(scope).read_automation_agenda!({})
      const wakeBy = async (triggerId: string | undefined) => {
        if (!triggerId) throw new Error('The fixture needs a stored routine')
        await agentConversations().updateOne(
          { sessionId },
          {
            $set: {
              claudeCodePreviewContext: {
                activeTurnKey: scope.turnKey,
                activeTurnOrigin: scope.turnOrigin,
                activeScheduledTriggerId: triggerId,
              },
            },
          },
        )
      }

      expect((await read()).isError).toBe(true)
      const request = {
        name: 'Revisão da semana',
        messageTemplate: 'Read the automation schedule',
        targetSessionId: sessionId,
        triggerType: 'cron' as const,
        cronExpression: '0 9 * * 1',
        timeZone: 'America/Sao_Paulo',
        dedupeKey,
      }
      const create = () => createTrigger(request, { teamId, userId, source: 'user' })
      const [first, second] = await Promise.all([create(), create()])

      expect(first.id).toBeDefined()
      expect(first.id).toBe(second.id)
      expect(scheduled.at(0)).toBe(first.id)
      expect(scheduled).toHaveLength(1)
      expect(await agentTriggers().countDocuments({ teamId, userId, dedupeKey })).toBe(1)
      expect((await read()).isError).toBe(true)

      const unrelated = await createTrigger(
        { ...request, name: 'Another routine', dedupeKey: undefined, cronExpression: '0 10 * * 2' },
        { teamId, userId, source: 'user' },
      )

      await wakeBy(unrelated.id)
      expect((await read()).isError).toBe(true)

      await wakeBy(first.id)
      const allowed = await read()

      expect(allowed.isError).not.toBe(true)
      expect(JSON.stringify(allowed)).toContain('Revisão da semana')
      expect(JSON.stringify(allowed)).not.toContain('Read the automation schedule')
      await agentConversations().updateOne(
        { sessionId },
        { $set: { participantIds: [new ObjectId().toHexString()] } },
      )
      expect((await read()).isError).toBe(true)
    } finally {
      await agentTriggers().deleteMany({ teamId })
      await agentConversations().deleteOne({ sessionId })
      await removeAccess(teamId)
      await closeDb()
    }
  },
)

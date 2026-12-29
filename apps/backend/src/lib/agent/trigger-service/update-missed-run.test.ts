import { afterEach, describe, expect, setSystemTime, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { useDb } from '@/lib/test/doubles/db'

import type { AgentTrigger } from '../trigger-db'

const OWNER = new ObjectId().toHexString()
const TEAM = new ObjectId().toHexString()
const triggerId = new ObjectId()
const writes: Record<string, Record<string, unknown>>[] = []
const at = (time: string) => new Date(`2026-11-13T${time}:00Z`)
const DUE = at('09:00')
const GRACE = at('09:15')

const original: AgentTrigger = {
  _id: triggerId,
  userId: OWNER,
  teamId: TEAM,
  name: 'Morning digest',
  messageTemplate: 'Summarize',
  triggerType: 'cron',
  cronExpression: '0 9 * * *',
  timeZone: 'UTC',
  targetSessionId: 'bound-session',
  enabled: true,
  configRevision: 1,
  missedRunAt: DUE,
  lastFiredAt: new Date('2026-11-12T09:00:03.000Z'),
  createdAt: at('08:00'),
  updatedAt: at('08:30'),
}
let cronTrigger = original

const rows: Record<string, unknown> = {
  teams: {
    _id: new ObjectId(TEAM),
    name: 'Team',
    ownerID: new ObjectId(OWNER),
    contactEmails: [],
    createdAt: new Date(),
    members: [{ userId: new ObjectId(OWNER), role: 'ADMINISTRATOR', joinedAt: new Date() }],
  },
}

function collection(name: string) {
  return {
    findOne: () => Promise.resolve(name === 'agent_triggers' ? cronTrigger : (rows[name] ?? null)),
    countDocuments: () => Promise.resolve(0),
    findOneAndUpdate: () => Promise.resolve(null),
    updateOne: (
      filter: { configRevision?: number },
      update: Record<string, Record<string, unknown>>,
    ) => {
      if (name === 'agent_triggers') {
        if (filter.configRevision !== cronTrigger.configRevision)
          return Promise.resolve({ matchedCount: 0, modifiedCount: 0 })
        writes.push(update)
        cronTrigger = {
          ...cronTrigger,
          ...update.$set,
          configRevision:
            (cronTrigger.configRevision ?? 0) + Number(update.$inc?.configRevision ?? 0),
        }
        for (const key of Object.keys(update.$unset ?? {})) Reflect.deleteProperty(cronTrigger, key)
      }

      return Promise.resolve({ matchedCount: 1, modifiedCount: 1 })
    },
    insertOne: () => Promise.resolve({ insertedId: null }),
    updateMany: () => Promise.resolve({ matchedCount: 0, modifiedCount: 0 }),
    deleteMany: () => Promise.resolve({ deletedCount: 0 }),
    find: () => ({ toArray: () => Promise.resolve([]) }),
  }
}

useDb({
  db: () => ({ collection }) as never,
  withTransaction: (body: (session: never) => Promise<void>) => body({} as never),
})

const { updateTrigger } = await import('./update')
const { findMissedRun } = await import('../trigger-missed-runs')

afterEach(() => {
  setSystemTime()
  cronTrigger = original
  writes.length = 0
})

const edit = (patch: Parameters<typeof updateTrigger>[2]) =>
  updateTrigger(triggerId.toHexString(), OWNER, patch)

describe('the missed-run marker belongs to the schedule it was raised for', () => {
  test('a new cron expression clears it', async () => {
    await edit({ cronExpression: '0 10 * * *' })
    expect(cronTrigger.missedRunAt).toBeUndefined()
  })

  test('a new time zone clears it', async () => {
    await edit({ timeZone: 'Europe/Stockholm' })
    expect(cronTrigger.missedRunAt).toBeUndefined()
  })

  test('disabling clears it, so re-enabling starts clean', async () => {
    await edit({ enabled: false })
    expect(cronTrigger.missedRunAt).toBeUndefined()
  })

  test('a rename leaves it alone', async () => {
    await edit({ name: 'Renamed' })
    expect(cronTrigger.missedRunAt).toEqual(DUE)
  })
})

describe('the current cron schedule’s effective time', () => {
  test.each(['09:05', '09:20'])('a rename at %s keeps the 09:00 occurrence', async (time) => {
    cronTrigger = { ...original, missedRunAt: undefined }
    setSystemTime(at(time))

    await edit({ name: 'Renamed' })
    expect(writes[0]).toMatchObject({
      $set: { updatedAt: at(time), scheduleEffectiveAt: original.updatedAt },
      $inc: { configRevision: 1 },
    })
    expect(findMissedRun(cronTrigger, at('09:14'), original.createdAt)).toBeNull()
    const sweepAt = at(time) > GRACE ? at(time) : GRACE

    expect(findMissedRun(cronTrigger, sweepAt, original.createdAt)).toEqual(DUE)

    setSystemTime(at('09:25'))
    await edit({ messageTemplate: 'An updated digest' })
    expect(cronTrigger.scheduleEffectiveAt).toEqual(original.updatedAt)
    expect(cronTrigger.updatedAt).toEqual(at('09:25'))
    expect(findMissedRun(cronTrigger, at('09:25'), original.createdAt)).toEqual(DUE)
  })

  test('keeps an older row’s saved bound when its schedule history is unknown', async () => {
    cronTrigger = { ...original, missedRunAt: undefined, updatedAt: at('09:03') }
    setSystemTime(at('09:05'))

    await edit({ name: 'Renamed' })
    expect(cronTrigger.scheduleEffectiveAt).toEqual(at('09:03'))
    expect(findMissedRun(cronTrigger, GRACE, original.createdAt)).toBeNull()
  })

  test('a normal fire keeps the sweep quiet after an edit', async () => {
    const fired = at('09:01')

    cronTrigger = { ...original, missedRunAt: undefined, lastFiredAt: fired }
    setSystemTime(at('09:05'))

    await edit({ name: 'Renamed' })
    expect(cronTrigger.lastFiredAt).toEqual(fired)
    expect(findMissedRun(cronTrigger, GRACE, original.createdAt)).toBeNull()
  })

  test.each([{ cronExpression: '0 8 * * *' }, { timeZone: 'Europe/Stockholm' }])(
    'moves the effective time when saving %j and skips the already-past slot',
    async (patch) => {
      cronTrigger = { ...original, scheduleEffectiveAt: original.updatedAt }
      setSystemTime(at('09:05'))

      await edit(patch)
      expect(cronTrigger.scheduleEffectiveAt).toEqual(at('09:05'))
      expect(cronTrigger.missedRunAt).toBeUndefined()
      expect(findMissedRun(cronTrigger, GRACE, original.createdAt)).toBeNull()
    },
  )

  test('pausing and re-enabling starts counting from reactivation', async () => {
    cronTrigger = { ...original, scheduleEffectiveAt: original.updatedAt }
    setSystemTime(at('08:55'))
    await edit({ enabled: false })
    expect(findMissedRun(cronTrigger, GRACE, original.createdAt)).toBeNull()

    setSystemTime(at('09:20'))
    await edit({ enabled: true })
    expect(cronTrigger.scheduleEffectiveAt).toEqual(at('09:20'))
    expect(cronTrigger.missedRunAt).toBeUndefined()
    expect(findMissedRun(cronTrigger, at('09:20'), original.createdAt)).toBeNull()
  })
})

describe('stop points', () => {
  const save = async (stopPoints: string[], actor: Parameters<typeof updateTrigger>[1] = OWNER) => {
    await updateTrigger(triggerId.toHexString(), actor, { stopPoints })

    return writes[0]
  }

  test('are kept, and an empty list removes the field', async () => {
    expect((await save(['Send the email']))?.$set).toMatchObject({ stopPoints: ['Send the email'] })
    writes.length = 0
    expect((await save([]))?.$unset).toMatchObject({ stopPoints: true })
  })

  test('the same list writes nothing', async () => {
    cronTrigger = { ...original, stopPoints: ['Send the email'] }
    expect(await save(['Send the email'])).toBeUndefined()
  })
})

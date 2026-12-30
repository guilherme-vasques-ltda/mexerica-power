import { expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { useTriggerDb } from '@/lib/test/doubles/trigger-db'

import { assertPackageRoutineCaller, packageRoutineConnections } from './routine-connections'

const actor = { sessionId: 'session', teamId: 'team', userId: 'owner' }
const emptyId = new ObjectId()
const namedId = new ObjectId()
const legacyId = new ObjectId()
const rows = [
  { ...actor, _id: emptyId, packageConnections: [] },
  { ...actor, _id: namedId, packageConnections: ['gmail'] },
  { ...actor, _id: legacyId },
]

useTriggerDb({
  agentTriggers: () =>
    ({
      findOne: async (query: {
        _id: ObjectId
        targetSessionId: string
        teamId: string
        userId: string
      }) =>
        rows.find(
          (row) =>
            query._id.equals(row._id) &&
            query.targetSessionId === row.sessionId &&
            query.teamId === row.teamId &&
            query.userId === row.userId,
        ),
    }) as never,
})

test('scheduled, manual and recovered turns keep their exact scope and owner', async () => {
  expect(
    await packageRoutineConnections({ ...actor, scheduledTriggerId: emptyId.toHexString() }),
  ).toEqual([])
  const manual = { ...actor, automationId: namedId.toHexString() }

  expect(await packageRoutineConnections(manual)).toEqual(['gmail'])
  expect(
    await packageRoutineConnections({ ...actor, packageRoutineId: namedId.toHexString() }),
  ).toEqual(['gmail'])
  expect(
    await packageRoutineConnections({ ...actor, automationId: legacyId.toHexString() }),
  ).toBeUndefined()
  for (const key of ['sessionId', 'teamId', 'userId'] as const)
    expect(await packageRoutineConnections({ ...manual, [key]: 'other' })).toBeUndefined()
})

test('the running routine does not accept old grants and its grant cannot outlive the turn', () => {
  const active = { connections: [], turnKey: 'routine' }
  const valid = { routineConnections: [], tky: 'routine' }

  expect(() => assertPackageRoutineCaller(valid, active)).not.toThrow()
  expect(() => assertPackageRoutineCaller({})).not.toThrow()
  expect(() => assertPackageRoutineCaller({ tky: 'earlier-chat' }, active)).toThrow()
  expect(() => assertPackageRoutineCaller(valid)).toThrow()
  expect(() =>
    assertPackageRoutineCaller({ ...valid, routineConnections: ['gmail'] }, active),
  ).toThrow()
})

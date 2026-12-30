import { expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { useTriggerDb } from '@/lib/test/doubles/trigger-db'

import { assertPackageRoutineCaller, packageRoutineConnections } from './routine-connections'

const actor = { sessionId: 'session', teamId: 'team', userId: 'owner' }
const emptyId = new ObjectId()
const namedId = new ObjectId()
const legacyId = new ObjectId()
const invalidId = new ObjectId()
const rows = [
  { ...actor, targetSessionId: actor.sessionId, _id: emptyId, packageConnections: [] },
  { ...actor, targetSessionId: actor.sessionId, _id: namedId, packageConnections: ['gmail'] },
  { ...actor, targetSessionId: actor.sessionId, _id: legacyId },
  { ...actor, targetSessionId: actor.sessionId, _id: invalidId, packageConnections: null },
]

useTriggerDb({
  agentTriggers: () =>
    ({
      findOne: async ({ _id }: { _id: ObjectId }) => rows.find((row) => _id.equals(row._id)),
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
    await expect(packageRoutineConnections({ ...manual, [key]: 'other' })).rejects.toMatchObject({
      status: 403,
      code: 'routine_connection_scope_invalid',
    })
  await expect(
    packageRoutineConnections({
      ...actor,
      userId: 'other',
      scheduledTriggerId: emptyId.toHexString(),
    }),
  ).rejects.toMatchObject({ status: 403, code: 'routine_connection_scope_invalid' })
  await expect(
    packageRoutineConnections({ ...actor, automationId: invalidId.toHexString() }),
  ).rejects.toMatchObject({ status: 403, code: 'routine_connection_scope_invalid' })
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

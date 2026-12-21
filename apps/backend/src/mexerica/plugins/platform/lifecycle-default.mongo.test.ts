// The default lifecycle drops waiting approvals and scheduled jobs when an instance stops. Needs TEST_MONGODB_URI.
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'

import { createApprovals } from './approvals'
import { defaultLifecycle } from './lifecycle'
import { FIXTURE_ID, fixtureManifest, fixtureModule, newStats } from './lifecycle.fixture'
import { COLLECTION } from './store'
import { WORK_COLLECTION, jobRowId, work } from './work'

import type { InstanceKey } from './store'

const teamId = `team-${new ObjectId().toHexString()}`
const key: InstanceKey = {
  teamId,
  pluginId: FIXTURE_ID,
  instanceId: 'main',
  subjectKind: 'team',
  subjectId: teamId,
}
const op = { key, operationId: 'op', actor: 'owner-1' }
const binding = {
  teamId,
  holderId: 'user-1',
  pluginId: FIXTURE_ID,
  instanceId: 'main',
  botId: 'bot-1',
  accountId: 'none',
  tool: `${FIXTURE_ID}.write`,
  argsHash: 'h',
  declaration: 'd',
}

beforeAll(async () => {
  if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
    throw new Error('Use an isolated test database')
  await connectDb()
})
afterAll(async () => {
  for (const name of [COLLECTION, WORK_COLLECTION])
    await db().collection(name).deleteMany({ teamId })
  await closeDb()
})

test('switching an instance off drops its waiting approvals and its jobs, not another instance’s', async () => {
  const manifest = fixtureManifest()
  const lifecycle = defaultLifecycle(
    () => manifest,
    () => fixtureModule(newStats()),
  )
  const jobId = (k: InstanceKey) => jobRowId(k, 'sync')
  const other = { ...key, instanceId: 'other' }

  await lifecycle.install(op)
  await lifecycle.activate(op, { by: 'owner-1' })
  await createApprovals().grant(binding)
  await createApprovals().grant({ ...binding, instanceId: 'other' })
  for (const k of [key, other])
    await work().insertOne({
      _id: jobId(k),
      kind: 'job',
      teamId,
      pluginId: FIXTURE_ID,
      instanceId: k.instanceId,
      jobId: 'sync',
      state: 'idle',
    } as never)

  await lifecycle.deactivate({ ...op, operationId: 'off' })

  expect(await work().countDocuments({ teamId, kind: 'approval', instanceId: 'main' })).toBe(0)
  expect(await work().countDocuments({ teamId, kind: 'job', instanceId: 'main' })).toBe(0)
  expect(await work().countDocuments({ teamId, instanceId: 'other' })).toBe(2)
})

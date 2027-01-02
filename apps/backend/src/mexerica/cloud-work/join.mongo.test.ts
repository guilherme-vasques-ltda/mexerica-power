// The token a cloud computer joins with, against a real MongoDB: it makes one computer, of whoever
// asked for the work, and nothing once the machine is being removed.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { hashDeviceSecret, redeemDeviceJoinToken } from '@/lib/agent/devices/join-tokens'
import { agentDevices } from '@/lib/agent/devices/store'
import { closeDb, connectDb } from '@/lib/db'
import { signInWithVerifiedEmail } from '@/lib/identity'
import { teams, users } from '@/lib/identity/shared'
import { createTeamForUser } from '@/lib/identity/teams'

import { revokeJoinToken } from '../box-drivers/join-token-ref'
import { cloudMachines, mongoCloudMachineStore } from '../box-drivers/machines'

import { cloudWorkDeps } from './deps'
import { cloudDeviceId, readyCloudDevice } from './device'

const email = `cloud-work-${randomUUID().slice(0, 8)}@example.com`
const HOST = { label: 'cloud', platform: 'linux' }

describe.skipIf(!process.env.TEST_MONGODB_URI)('a cloud computer joining', () => {
  const machines = mongoCloudMachineStore()
  let userId = ''
  let id = ''

  const issue = () => cloudWorkDeps().issueToken(userId, id)
  const withCredential = () =>
    agentDevices().countDocuments({ userId, credentialHash: { $exists: true } })

  beforeAll(async () => {
    await connectDb()
    userId = (await signInWithVerifiedEmail(email)).id
  })
  beforeEach(async () => {
    await agentDevices().deleteMany({ userId })
    id = randomUUID()
    await machines.insert({
      _id: id,
      workId: id,
      teamId: 'team',
      userId,
      createdBy: userId,
      provider: 'boat',
      ephemeral: false,
      createdAt: new Date(),
    })
    await readyCloudDevice({ workId: id, teamId: 'team', userId }, new Date())
  })
  afterAll(async () => {
    await agentDevices().deleteMany({ userId })
    await cloudMachines().deleteMany({ userId })
    await users().deleteMany({ email })
    await closeDb()
  })

  test('becomes a computer of that person alone, shared with nobody', async () => {
    const { token, ref } = await issue()
    const joined = await redeemDeviceJoinToken(token, HOST)
    const device = await agentDevices().findOne({ deviceId: joined?.deviceId })

    expect(joined?.agentOnly).toBe(true)
    expect(joined?.deviceId).toBe(cloudDeviceId({ workId: id, teamId: 'team', userId }))
    expect(ref).toBe(hashDeviceSecret(token))
    expect((await machines.find(id))?.deviceId).toBe(joined?.deviceId)
    expect(device?.userId).toBe(userId)
    expect(device?.access).toBeUndefined()
    expect(device?.box).toBeUndefined()
  })

  test('a second token for the same machine makes no second computer', async () => {
    const [first, second] = [await issue(), await issue()]

    expect(await redeemDeviceJoinToken(first.token, HOST)).not.toBeNull()
    expect(await redeemDeviceJoinToken(second.token, HOST)).toBeNull()
    expect(await withCredential()).toBe(1)
  })

  test('a provider-account computer keeps its own controls when it joins', async () => {
    const team = await createTeamForUser(userId, 'Fixture')
    const cloudMachineId = randomUUID()

    try {
      await machines.insert({
        _id: cloudMachineId,
        accountId: 'fixture-account',
        machineId: 'fixture-machine',
        teamId: team.id,
        userId,
        createdBy: userId,
        provider: 'e2b',
        ephemeral: false,
        expiresAt: new Date(Date.now() + 60_000),
        createdAt: new Date(),
      })
      const { token, ref } = await cloudWorkDeps().issueToken(userId, cloudMachineId)

      expect(await machines.setJoinToken(cloudMachineId, ref)).toBe(true)
      const joined = await redeemDeviceJoinToken(token, HOST)
      const device = await agentDevices().findOne({ deviceId: joined?.deviceId })

      expect(joined?.deviceId).toBeTruthy()
      expect(joined?.agentOnly).toBeUndefined()
      expect(device?.driverMachine).toMatchObject({ accountId: 'fixture-account', teamId: team.id })
      expect(device?.allowLocalExec).toBe(true)
    } finally {
      await teams().deleteOne({ _id: new ObjectId(team.id) })
    }
  })

  test('a machine being removed gets no credential, late or with a revoked token', async () => {
    const late = await issue()

    await machines.markEnding(id, new Date())
    expect(await redeemDeviceJoinToken(late.token, HOST)).toBeNull()
    const revoked = await issue()

    await revokeJoinToken(revoked.ref)
    expect(await redeemDeviceJoinToken(revoked.token, HOST)).toBeNull()
    expect(await withCredential()).toBe(0)
  })
})

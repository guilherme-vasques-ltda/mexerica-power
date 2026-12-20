// One-off computer-access grants against a real MongoDB (MEP-393): a remembered
// "yes" is found for the actor who gave it, and Stop drops the conversation's
// grants on every computer it used, including a teammate's.
// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { revokeStandingAccessForActor } from '@/lib/claude-code-preview/computer-access-control'
import { closeDb, connectDb, db } from '@/lib/db'

import {
  grantComputerAccessInConversation,
  hasComputerAccessGrant,
  setupComputerAccessGrantIndexes,
} from './computer-access-grants'

const OWNER_A = new ObjectId().toHexString()
const MANAGER_B = new ObjectId().toHexString()
const SESSION = `session-${new ObjectId().toHexString()}`

const grants = () => db().collection('mexerica_computer_access_grants')
const devices = () => db().collection('agent_devices')

const deviceRow = (userId: string, deviceId: string) => ({
  userId,
  deviceId,
  label: deviceId,
  platform: 'darwin',
  allowLocalExec: true,
  createdAt: new Date(),
  updatedAt: new Date(),
})

describe.skipIf(!process.env.TEST_MONGODB_URI)('computer access grants (real MongoDB)', () => {
  beforeAll(async () => {
    await connectDb()
    await setupComputerAccessGrantIndexes()
    await devices().insertMany([deviceRow(OWNER_A, 'mac-a'), deviceRow(MANAGER_B, 'mac-b')])
  })

  afterAll(async () => {
    await grants().deleteMany({ sessionId: SESSION })
    await devices().deleteMany({ userId: { $in: [OWNER_A, MANAGER_B] } })
    await closeDb()
  })

  test('a remembered yes counts only at the cut mark it was given in (MEP-1077)', async () => {
    const grant = {
      sessionId: SESSION,
      ownerUserId: OWNER_A,
      deviceId: 'mac-stop',
      kind: 'screen' as const,
    }

    await grantComputerAccessInConversation({ ...grant, stopMark: 'mark-1' })
    expect(await hasComputerAccessGrant({ ...grant, stopMark: 'mark-1' })).toBe(true)
    expect(await hasComputerAccessGrant({ ...grant, stopMark: 'mark-2' })).toBe(false)
    expect(await hasComputerAccessGrant(grant)).toBe(false)
    await grantComputerAccessInConversation({ ...grant, stopMark: 'mark-2' })
    expect(await hasComputerAccessGrant({ ...grant, stopMark: 'mark-2' })).toBe(true)
    await grantComputerAccessInConversation(grant)
    expect(await hasComputerAccessGrant(grant)).toBe(true)
    expect(await hasComputerAccessGrant({ ...grant, stopMark: 'mark-2' })).toBe(false)
  })

  test('a remembered yes is found for the actor who gave it, and only them', async () => {
    await grantComputerAccessInConversation({
      sessionId: SESSION,
      ownerUserId: MANAGER_B,
      deviceId: 'mac-a',
      kind: 'apps',
    })

    expect(
      await hasComputerAccessGrant({
        sessionId: SESSION,
        ownerUserId: MANAGER_B,
        deviceId: 'mac-a',
        kind: 'apps',
      }),
    ).toBe(true)
    expect(
      await hasComputerAccessGrant({
        sessionId: SESSION,
        ownerUserId: OWNER_A,
        deviceId: 'mac-a',
        kind: 'apps',
      }),
    ).toBe(false)
  })

  test('Stop in the manager own conversation drops grants on a teammate computer too', async () => {
    await grantComputerAccessInConversation({
      sessionId: SESSION,
      ownerUserId: MANAGER_B,
      deviceId: 'mac-b',
      kind: 'terminal',
    })
    expect(
      await hasComputerAccessGrant({
        sessionId: SESSION,
        ownerUserId: MANAGER_B,
        deviceId: 'mac-a',
        kind: 'apps',
      }),
    ).toBe(true)

    // B stops their own turn: the conversation is B's, the Mac it used is A's.
    await revokeStandingAccessForActor(MANAGER_B, MANAGER_B, undefined, SESSION)

    expect(
      await hasComputerAccessGrant({
        sessionId: SESSION,
        ownerUserId: MANAGER_B,
        deviceId: 'mac-a',
        kind: 'apps',
      }),
    ).toBe(false)
    expect(
      await hasComputerAccessGrant({
        sessionId: SESSION,
        ownerUserId: MANAGER_B,
        deviceId: 'mac-b',
        kind: 'terminal',
      }),
    ).toBe(false)
  })
})

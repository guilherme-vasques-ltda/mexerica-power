// Sharing a computer that is off: whoever had no use may go unheard, whoever lost it may not,
// however often the same change is asked for. Against a real MongoDB, where the write notes them.
// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { closeActorStreams } from '@/lib/agent/devices/box-access'
import { setTeamUse } from '@/lib/agent/devices/device-grants'
import { createLocalTunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { holderChannel, revokeAckChannel } from '@/lib/agent/devices/local-runtime/protocol'
import { agentDevices, getAgentDevice, upsertAgentDevice } from '@/lib/agent/devices/store'
import { closeDb, connectDb } from '@/lib/db'
import { createAgentDeviceBoxRoutes } from '@/routes/agent/routes-devices-box'
import { createDeviceShareRoutes } from '@/routes/agent/routes-devices-share'

import { pendingRevocations, settleRevocation } from './revoking'
import { revokeShare } from './share-revocation'

import type { PendingRevocation } from './revoking'
import type { TunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import type { AgentDevice } from '@/lib/agent/devices/store'
import type { AuthVariables } from '@/middleware/auth'
import type { AgentDeviceRouteDependencies } from '@/routes/agent/routes-devices'

const OWNER = new ObjectId().toHexString()
const TEAM = new ObjectId().toHexString()
const by = { actorUserId: OWNER, via: 'share' as const }

describe.skipIf(!process.env.TEST_MONGODB_URI)('sharing a computer that is off', () => {
  let deviceId: string
  let bus: TunnelBus

  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await agentDevices().deleteMany({ userId: OWNER })
    await closeDb()
  })

  beforeEach(async () => {
    deviceId = new ObjectId().toHexString()
    bus = createLocalTunnelBus()
    await upsertAgentDevice(OWNER, {
      deviceId,
      label: 'Mac',
      platform: 'darwin',
      allowLocalExec: true,
    })
  })

  const grant = (userIds: string[], everyone = false) =>
    setTeamUse(OWNER, deviceId, TEAM, { everyone, userIds }, by)
  const waiting = async () =>
    new Set((await pendingRevocations({ userId: OWNER, deviceId }, TEAM)).map((one) => one.userId))
  /** The computer comes back: its holder answers each revocation, leaving `remaining` open. */
  const online = (remaining = 0) =>
    bus.subscribe(holderChannel(OWNER, deviceId), (raw) => {
      const { ackId = '' } = JSON.parse(raw) as { ackId?: string }

      void bus.publish(revokeAckChannel(ackId), JSON.stringify({ ackId, closed: 0, remaining }))
    })
  const access = {
    getDevice: getAgentDevice,
    listDevices: async () => [],
    listBoxes: () => agentDevices().find({ 'box.teamId': TEAM }).toArray(),
    listGranted: async () => [],
    findGranted: async () => [],
    role: async () => 'EDITOR' as const,
  }
  const revoke = (device: AgentDevice, lost: string[], team: string, one: PendingRevocation[]) =>
    revokeShare(device, lost, team, one, {
      close: (computer, actorId, teamId) => closeActorStreams(computer, actorId, teamId, bus),
      settle: settleRevocation,
    })
  /** The status the owner gets for changing who may use the computer. */
  const put = async (routes: Hono<{ Variables: AuthVariables }>, path: string, body: object) => {
    const server = new Hono<{ Variables: AuthVariables }>()

    server.use('*', async (c, next) => {
      c.set('userId', OWNER)
      await next()
    })
    server.onError((error, c) => c.body(null, 'status' in error ? (error.status as 400) : 500))
    server.route('/', routes)
    const response = await server.request(`/devices/${deviceId}/${path}?teamId=${TEAM}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })

    return response.status
  }
  /** Asks to share with these people only; `meanwhile` runs between the read and the write. */
  const share = (
    userIds: string[],
    meanwhile?: () => Promise<unknown>,
    members = ['ana', 'bia', 'caio'],
  ) =>
    put(
      createDeviceShareRoutes({
        access,
        isMember: async () => true,
        teamMembers: async () => [OWNER, ...members].map((id) => ({ id })),
        setUse: async (...change) => {
          await meanwhile?.()

          return setTeamUse(...change)
        },
        waiting: pendingRevocations,
        revokeStreams: revoke,
        listTrusts: async () => [],
        dropTrusts: async () => {},
      }),
      'share',
      { level: 'full', everyone: false, userIds },
    )

  test('sharing with one person, when no one had use, is saved without a confirmation', async () => {
    expect(await share(['ana'])).toBe(200)
    expect(await waiting()).toEqual(new Set())
  })

  test('taking use away waits for the computer, on every retry, until it confirms', async () => {
    await grant(['ana'])
    expect(await share([])).toBe(503)
    expect(await share([])).toBe(503)
    expect(await share(['bia'])).toBe(503)
    expect(await waiting()).toEqual(new Set(['ana']))

    await online()
    expect(await share(['bia'])).toBe(200)
    expect(await waiting()).toEqual(new Set())
  })

  test('from everyone to one person waits for the rest', async () => {
    await grant([], true)
    expect(await share(['ana'])).toBe(503)
    expect(await waiting()).toEqual(new Set(['bia', 'caio']))
  })

  test('use given between the read and the write is waited for too', async () => {
    expect(await share(['ana'], () => grant(['caio']))).toBe(503)
    expect(await waiting()).toEqual(new Set(['caio']))
  })

  test('someone who had no use still fails the change when a stream stays open', async () => {
    await online(1)
    expect(await share(['ana'])).toBe(503)
  })

  test('someone who had no use still fails the change when the request cannot be sent', async () => {
    bus = { ...bus, publish: () => Promise.reject(new Error('Redis is down')) }
    expect(await share(['ana'])).toBe(503)
  })

  test('getting use back ends the wait', async () => {
    await grant(['ana'])
    expect(await share([])).toBe(503)
    expect(await share(['ana'])).toBe(200)
    expect(await waiting()).toEqual(new Set())
  })

  test('someone who left the team while waited for is still waited for', async () => {
    await grant(['ana', 'bia'])
    expect(await share(['bia'])).toBe(503)
    expect(await share(['bia'], undefined, ['bia'])).toBe(503)
    expect(await waiting()).toEqual(new Set(['ana']))
  })

  test('confirming an earlier change leaves a later one waiting', async () => {
    const computer = { userId: OWNER, deviceId }

    await grant(['ana'])
    await share([])
    const [earlier] = await pendingRevocations(computer, TEAM)

    await share([])
    await settleRevocation(computer, earlier!)
    expect(await waiting()).toEqual(new Set(['ana']))
  })

  test("a cloud computer's own access list follows the same rule", async () => {
    await agentDevices().updateOne(
      { userId: OWNER, deviceId },
      { $set: { box: { provider: 'instabox', teamId: TEAM, createdBy: OWNER } as never } },
    )
    const allow = (...userIds: string[]) =>
      put(
        createAgentDeviceBoxRoutes({
          access,
          setTeamUse,
          teamMembers: async () => [OWNER, 'ana', 'bia'].map((id) => ({ id, role: 'EDITOR' })),
          waitingRevocations: pendingRevocations,
          revokeStreams: revoke,
        } as Partial<AgentDeviceRouteDependencies> as AgentDeviceRouteDependencies),
        'box/access',
        { everyone: false, userIds },
      )

    expect(await allow('ana')).toBe(200)
    expect(await allow('bia')).toBe(503)
    expect(await allow('bia')).toBe(503)
    expect(await waiting()).toEqual(new Set(['ana']))

    await online()
    expect(await allow('bia')).toBe(200)
    expect(await waiting()).toEqual(new Set())
  })
})

import { expect, test } from 'bun:test'

import { createLocalTunnelBus } from './local-runtime/bus'
import { holderChannel, revokeAckChannel } from './local-runtime/protocol'

import {
  allows,
  canOpenDevice,
  deviceAccess,
  listAccessibleDevices,
  losingUse,
  requireBoxDeletion,
  requireDeviceAccess,
  revokeBoxStreams,
} from './box-access'

import type { DeviceAccessDeps } from './box-access'
import type { AgentDevice, DeviceGrant } from './store'

const grant = (over: Partial<DeviceGrant> = {}): DeviceGrant => ({
  teamId: 't1',
  everyone: false,
  userIds: [],
  managerIds: [],
  ...over,
})
const box: AgentDevice = {
  userId: 'host',
  deviceId: 'b1',
  label: 'Box',
  platform: 'linux',
  allowLocalExec: true,
  createdAt: new Date(),
  updatedAt: new Date(),
  box: { provider: 'instabox', teamId: 't1', createdBy: 'creator' },
  access: [grant({ userIds: ['mate'], managerIds: ['lead'] })],
}
const laptop: AgentDevice = {
  userId: 'owner',
  deviceId: 'mac',
  label: 'Mac mini',
  platform: 'darwin',
  allowLocalExec: true,
  createdAt: new Date(),
  updatedAt: new Date(),
  access: [grant({ userIds: ['mate'], managerIds: ['lead'] })],
}
const deps = (
  devices: { boxes?: AgentDevice[]; granted?: AgentDevice[]; own?: AgentDevice[] },
  members: string[] = ['creator', 'owner', 'mate', 'lead', 'admin'],
): DeviceAccessDeps => ({
  getDevice: (owner, id) =>
    Promise.resolve(
      (devices.own ?? []).find((d) => d.userId === owner && d.deviceId === id) ?? null,
    ),
  listDevices: (owner) => Promise.resolve((devices.own ?? []).filter((d) => d.userId === owner)),
  listBoxes: (team) => Promise.resolve(team === 't1' ? (devices.boxes ?? []) : []),
  listGranted: (team) => Promise.resolve(team === 't1' ? (devices.granted ?? []) : []),
  findGranted: (team, id) =>
    Promise.resolve(team === 't1' ? (devices.granted ?? []).filter((d) => d.deviceId === id) : []),
  // Roles confer nothing on a computer; only membership counts.
  role: (actor, team) =>
    Promise.resolve(team === 't1' && members.includes(actor) ? 'EDITOR' : null),
})

test('the owner, then the grant: managers manage, the rest it names use, roles confer nothing', () => {
  expect(deviceAccess(box, 'creator', 't1')).toBe('owner')
  expect(deviceAccess(box, 'lead', 't1')).toBe('manage')
  expect(deviceAccess(box, 'mate', 't1')).toBe('use')
  expect(deviceAccess(box, 'admin', 't1')).toBeNull()
  // The transport owner is not the owner once the computer has passed to someone else.
  expect(deviceAccess(box, 'host', 't1')).toBeNull()
  expect(deviceAccess(laptop, 'owner', undefined)).toBe('owner')
  expect(deviceAccess(laptop, 'mate', 't1')).toBe('use')
  expect(deviceAccess(laptop, 'mate', 't2')).toBeNull()
  expect(deviceAccess({ ...laptop, access: [grant({ everyone: true })] }, 'x', 't1')).toBe('use')
})

test('a cloud computer counts only in its own team, even for its owner', () => {
  expect(deviceAccess(box, 'creator', 't2')).toBeNull()
  expect(deviceAccess(box, 'mate', undefined)).toBeNull()
})

test('each level allows what is below it', () => {
  expect(allows('owner', 'manage')).toBe(true)
  expect(allows('manage', 'use')).toBe(true)
  expect(allows('manage', 'owner')).toBe(false)
  expect(allows('use', 'manage')).toBe(false)
  expect(allows(null, 'use')).toBe(false)
})

test('a teammate uses a computer granted to them, everything but managing it', async () => {
  const d = deps({ granted: [laptop] })

  expect(await requireDeviceAccess('mate', 't1', 'mac', 'use', d)).toBe(laptop)
  expect(await requireDeviceAccess('lead', 't1', 'mac', 'manage', d)).toBe(laptop)
  await expect(requireDeviceAccess('mate', 't1', 'mac', 'manage', d)).rejects.toMatchObject({
    status: 404,
  })
  await expect(requireDeviceAccess('lead', 't1', 'mac', 'owner', d)).rejects.toMatchObject({
    status: 404,
  })
  expect((await listAccessibleDevices('mate', 't1', d)).map((x) => x.deviceId)).toEqual(['mac'])
})

test('nothing of a teammate’s computer is left once its owner or the viewer leaves the team', async () => {
  const ownerGone = deps({ granted: [laptop] }, ['mate', 'lead'])
  const mateGone = deps({ granted: [laptop] }, ['owner', 'lead'])

  await expect(requireDeviceAccess('mate', 't1', 'mac', 'use', ownerGone)).rejects.toMatchObject({
    status: 404,
  })
  expect(await listAccessibleDevices('mate', 't1', ownerGone)).toEqual([])
  await expect(requireDeviceAccess('mate', 't1', 'mac', 'use', mateGone)).rejects.toMatchObject({
    status: 404,
  })
})

test('a cloud computer stays with its team: its owner and grant decide, admins get nothing', async () => {
  const d = deps({ boxes: [box] })

  expect(await requireDeviceAccess('creator', 't1', 'b1', 'owner', d)).toBe(box)
  expect(await requireDeviceAccess('lead', 't1', 'b1', 'manage', d)).toBe(box)
  expect(await requireDeviceAccess('mate', 't1', 'b1', 'use', d)).toBe(box)
  for (const actor of ['admin', 'stranger'])
    await expect(requireDeviceAccess(actor, 't1', 'b1', 'use', d)).rejects.toMatchObject({
      status: 404,
    })
  await expect(requireDeviceAccess('creator', 't2', 'b1', 'use', d)).rejects.toMatchObject({
    status: 404,
  })
})

test('ambiguous device IDs in the same team fail closed rather than selecting an owner', async () => {
  const d = deps({ boxes: [box, { ...box, userId: 'other-host' }] })

  await expect(requireDeviceAccess('creator', 't1', 'b1', 'use', d)).rejects.toMatchObject({
    status: 404,
  })
})

test('asking for your own Box without its team is a 400, not an empty answer', async () => {
  const own = { ...box, userId: 'creator' }

  await expect(
    requireDeviceAccess('creator', undefined, 'b1', 'use', deps({ own: [own], boxes: [own] })),
  ).rejects.toMatchObject({ status: 400, code: 'team_required' })
})

test('losing use spares the owner, managers and whoever stays on the list', () => {
  const members = ['creator', 'lead', 'mate', 'other']

  expect(losingUse(members, box, 't1', { everyone: false, userIds: ['mate'] })).toEqual(['other'])
  expect(losingUse(members, box, 't1', { everyone: false, userIds: [] })).toEqual(['mate', 'other'])
  expect(losingUse(members, box, 't1', { everyone: true, userIds: [] })).toEqual([])
})

test('a team Box is deleted by its owner or any team administrator, not by a manager or member', async () => {
  const d = deps({ boxes: [box] }, ['creator', 'lead', 'mate', 'admin'])
  const asAdmin: DeviceAccessDeps = {
    ...d,
    role: (actor, team) =>
      Promise.resolve(team === 't1' ? (actor === 'admin' ? 'ADMINISTRATOR' : 'EDITOR') : null),
  }

  expect(await requireBoxDeletion('creator', 't1', 'b1', asAdmin)).toBe(box)
  expect(await requireBoxDeletion('admin', 't1', 'b1', asAdmin)).toBe(box)
  for (const actor of ['lead', 'mate'])
    await expect(requireBoxDeletion(actor, 't1', 'b1', asAdmin)).rejects.toMatchObject({
      status: 404,
    })
  // An administrator of another team reaches nothing here.
  await expect(requireBoxDeletion('admin', 't2', 'b1', asAdmin)).rejects.toMatchObject({
    status: 404,
  })
})

test('opening a stream re-checks the current grant on this computer, fail closed', async () => {
  const load = (device: AgentDevice | null) => async () => device

  expect(await canOpenDevice('owner', 'mac', 'mate', 't1', load(laptop))).toBe(true)
  expect(await canOpenDevice('owner', 'mac', 'lead', 't1', load(laptop))).toBe(true)
  expect(await canOpenDevice('owner', 'mac', 'admin', 't1', load(laptop))).toBe(false)
  // The owner's own opens do not need a grant; grants exclude the owner by design.
  expect(await canOpenDevice('owner', 'mac', 'owner', 't1', load(laptop))).toBe(true)
  expect(await canOpenDevice('owner', 'mac', 'owner', 't1', load({ ...laptop, access: [] }))).toBe(
    true,
  )
  // The grant was removed (admin_remove) while an open was in flight.
  expect(await canOpenDevice('owner', 'mac', 'mate', 't1', load({ ...laptop, access: [] }))).toBe(
    false,
  )
  // Another team's grant does not carry over, and a missing device fails closed.
  expect(await canOpenDevice('owner', 'mac', 'mate', 't2', load(laptop))).toBe(false)
  expect(await canOpenDevice('owner', 'mac', 'mate', 't1', load(null))).toBe(false)
  // A team member absent from the Box's use list gets no open (pins the re-check).
  expect(await canOpenDevice('host', 'b1', 'admin', 't1', load(box))).toBe(false)
  expect(await canOpenDevice('host', 'b1', 'mate', 't1', load({ ...box, access: [] }))).toBe(false)
  // A Box counts only in its own team.
  expect(await canOpenDevice('host', 'b1', 'mate', 't1', load(box))).toBe(true)
  // A Box follows the device's use list, not bare membership: dropped from it, no open.
  expect(await canOpenDevice('host', 'b1', 'creator', 't1', load(box))).toBe(true)
  expect(await canOpenDevice('host', 'b1', 'mate', 't2', load(box))).toBe(false)
})

test('revocation with no holder subscribed is unconfirmed, not success', async () => {
  const bus = createLocalTunnelBus()
  const device = { ...laptop }

  await expect(revokeBoxStreams([device], ['mate'], 't1', bus)).rejects.toMatchObject({
    status: 503,
  })
})

test('revocation succeeds only when the holder confirms the stream closed', async () => {
  const bus = createLocalTunnelBus()
  const device = { ...laptop }
  const off = await bus.subscribe(holderChannel(device.userId, device.deviceId), (raw) => {
    const message = JSON.parse(raw) as { t: string; ackId?: string }

    if (message.t === 'revoke-actor' && message.ackId)
      void bus.publish(
        revokeAckChannel(message.ackId),
        JSON.stringify({ ackId: message.ackId, closed: 1, remaining: 0 }),
      )
  })

  try {
    await revokeBoxStreams([device], ['mate'], 't1', bus)
  } finally {
    off()
  }
})

test('revocation that leaves a stream open is unconfirmed', async () => {
  const bus = createLocalTunnelBus()
  const device = { ...laptop }
  const off = await bus.subscribe(holderChannel(device.userId, device.deviceId), (raw) => {
    const message = JSON.parse(raw) as { t: string; ackId?: string }

    if (message.t === 'revoke-actor' && message.ackId)
      void bus.publish(
        revokeAckChannel(message.ackId),
        JSON.stringify({ ackId: message.ackId, closed: 0, remaining: 1 }),
      )
  })

  try {
    await expect(revokeBoxStreams([device], ['mate'], 't1', bus)).rejects.toMatchObject({
      status: 503,
    })
  } finally {
    off()
  }
})

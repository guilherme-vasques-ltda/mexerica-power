import { describe, expect, test } from 'bun:test'

import { cloudDeviceId } from '../cloud-work/device'

import { boatBinding } from './boat'

import type { AgentDevice } from '@/lib/agent/devices/store'
import type { CloudMachine } from '../box-drivers/machines'
import type { CloudWorkSpan } from '../cloud-work/spans'

const owner = { teamId: 'team', userId: 'owner', workId: 'work' }
const { teamId, userId, workId } = owner
const deviceId = cloudDeviceId(owner)
const now = new Date('2027-01-01T00:00:00Z')
const later = new Date(now.getTime() + 60_000)
const device: AgentDevice = {
  deviceId,
  userId,
  label: 'Cloud',
  platform: 'linux',
  allowLocalExec: true,
  cloudWork: { teamId, workId },
  credentialHash: 'joined',
  createdAt: now,
  updatedAt: now,
}
const machine: CloudMachine = {
  ...owner,
  _id: 'order',
  provider: 'boat',
  machineId: 'disk',
  deviceId,
  createdBy: userId,
  ephemeral: false,
  createdAt: now,
}
const span: CloudWorkSpan = {
  _id: 'reservation',
  teamId,
  userId,
  cloudMachineId: machine._id,
  microsPerHour: 1,
  from: now,
  until: later,
  readyAt: now,
  open: true,
}
const limits = { teamSeconds: 60, maxRunning: 1, microsPerHour: 1, dailyMicros: 1 }
const live: NonNullable<Parameters<typeof boatBinding>[2]> = {
  member: async (person, team) => person === userId && team === teamId,
  limits: async (team) => (team === teamId ? limits : null),
  machine: async (id) => (id === workId ? machine : null),
  span: async (id) => (id === machine._id ? span : null),
  now: () => now,
}
const denied = { status: 404, code: 'device_not_found' }

describe('Boat session binding', () => {
  test('uses an existing reservation through renewal, even in the last slot', async () => {
    const key = await boatBinding(device, teamId, live)
    const renewed = { ...span, until: new Date(later.getTime() + 60_000), untold: true as const }

    expect(key).toBeTruthy()
    expect(await boatBinding(device, teamId, { ...live, span: async () => renewed })).toBe(key)
    expect(
      await boatBinding(device, teamId, {
        ...live,
        machine: async () => ({ ...machine, machineId: 'replacement' }),
      }),
    ).not.toBe(key)
    expect(
      await boatBinding(device, teamId, {
        ...live,
        span: async () => ({ ...span, _id: 'next-start' }),
      }),
    ).not.toBe(key)
  })

  test('refuses another team, an invalid device or a revoked entitlement', async () => {
    await expect(boatBinding(device, 'other', live)).rejects.toMatchObject(denied)
    for (const changed of [
      { cloudWork: undefined },
      { cloudWork: { teamId, workId, failedAt: now } },
      { credentialHash: undefined },
      { deviceId: 'wrong' },
      { userId: 'wrong' },
    ])
      await expect(boatBinding({ ...device, ...changed }, teamId, live)).rejects.toMatchObject(
        denied,
      )
    for (const changed of [
      { member: async () => false },
      { limits: async () => null },
      { limits: async () => ({ ...limits, teamSeconds: 0 }) },
      { machine: async () => null },
      { span: async () => null },
    ])
      await expect(boatBinding(device, teamId, { ...live, ...changed })).rejects.toMatchObject(
        denied,
      )
  })

  test('only the server machine joined to this work can be bound', async () => {
    for (const changed of [
      { machineId: undefined },
      { accountId: 'shared' },
      { provider: 'other' },
      { teamId: 'other' },
      { userId: 'other' },
      { workId: 'other' },
      { deviceId: 'other' },
      { endingAt: now },
      { delivering: { by: 'other', until: later } },
      { delivered: true as const },
      { expiresAt: now },
    ])
      await expect(
        boatBinding(device, teamId, { ...live, machine: async () => ({ ...machine, ...changed }) }),
      ).rejects.toMatchObject(denied)
  })

  test('no starting, expired, closed or unrelated reservation can authorize use', async () => {
    for (const changed of [
      { readyAt: undefined },
      { readyAt: later },
      { from: later },
      { until: now },
      { to: now },
      { open: undefined },
      { cloudMachineId: 'other' },
      { userId: 'other' },
      { teamId: 'other' },
    ])
      await expect(
        boatBinding(device, teamId, { ...live, span: async () => ({ ...span, ...changed }) }),
      ).rejects.toMatchObject(denied)
  })
})

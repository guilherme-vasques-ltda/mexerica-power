import { expect, test } from 'bun:test'

import { instaboxBinding } from './instabox'

import type { AgentDevice, AgentDeviceBox } from '@/lib/agent/devices/store'

const box: AgentDeviceBox = {
  provider: 'instabox',
  teamId: 'team',
  accountId: 'account',
  sandboxId: 'machine',
  createdBy: 'owner',
}
const device: AgentDevice = {
  userId: 'host',
  deviceId: 'computer',
  label: 'Box',
  platform: 'linux',
  allowLocalExec: true,
  createdAt: new Date(),
  updatedAt: new Date(),
  box,
}

test('the same machine keeps its binding across a rename, idle policy change or host update', async () => {
  const before = await instaboxBinding(device, 'team')
  const after = await instaboxBinding(
    {
      ...device,
      label: 'Renamed',
      box: { ...box, idleMinutes: 45, updateStartedAt: new Date() },
    },
    'team',
  )

  expect(before).toMatch(/^[a-f0-9]{64}$/)
  expect(after).toBe(before)
})

test('a session cannot move to another machine, account, team, owner or tunnel', async () => {
  const before = await instaboxBinding(device, 'team')

  for (const change of [
    { sandboxId: 'other' },
    { accountId: 'other' },
    { accountId: undefined },
    { teamId: 'other' },
    { createdBy: 'other' },
  ]) {
    const target = { ...box, ...change }
    const next = await instaboxBinding({ ...device, box: target }, target.teamId)

    expect(next).not.toBe(before)
  }
  for (const change of [{ userId: 'other' }, { deviceId: 'other' }])
    expect(await instaboxBinding({ ...device, ...change }, 'team')).not.toBe(before)
})

test('no pending order, other provider or ambiguous device can bind as instabox', async () => {
  const refused = { status: 404, code: 'device_not_found' }
  const targets: Partial<AgentDevice>[] = [
    { box: undefined },
    { box: { ...box, provider: 'stock' } },
    { box: { ...box, provider: 'k8s' } },
    { box: { ...box, sandboxId: undefined } },
    { box: { ...box, sandboxId: ' ' } },
    { box: { ...box, accountId: '' } },
    { box: { ...box, retiredAt: new Date() } },
    { cloudWork: { workId: 'work', teamId: 'team' } },
  ]

  for (const change of targets)
    await expect(instaboxBinding({ ...device, ...change }, 'team')).rejects.toMatchObject(refused)
  await expect(instaboxBinding(device, 'other')).rejects.toMatchObject(refused)
})

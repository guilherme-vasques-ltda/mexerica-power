import { expect, test } from 'bun:test'

import { stockBinding } from './stock'

import type { AgentDevice } from '@/lib/agent/devices/store'

const teamId = 'team'
const device: AgentDevice = {
  deviceId: 'computer',
  userId: 'owner',
  label: 'Cloud',
  platform: 'linux',
  allowLocalExec: true,
  box: { provider: 'stock', teamId },
  createdAt: new Date(),
  updatedAt: new Date(),
}
const install = { _id: 'order', machineId: 'machine', generation: 1 }
const unavailable = { status: 404, code: 'device_not_found' }
const read = () => Promise.resolve(install)
const unexpected = () => Promise.reject(new Error('unexpected stock lookup'))

test('a binding survives a reconnect but not a new order, machine, install or device', async () => {
  const key = await stockBinding(device, teamId, read)

  expect(await stockBinding({ ...device, updatedAt: new Date() }, teamId, read)).toBe(key)
  for (const change of [{ _id: 'next' }, { machineId: 'replacement' }, { generation: 2 }])
    expect(
      await stockBinding(device, teamId, () => Promise.resolve({ ...install, ...change })),
    ).not.toBe(key)
  for (const change of [
    { deviceId: 'second' },
    { userId: 'other' },
    { box: { provider: 'stock' as const, teamId, createdBy: 'manager' } },
  ])
    expect(await stockBinding({ ...device, ...change }, teamId, read)).not.toBe(key)
})

test('other teams, retired computers and non-stock providers cannot reach stock', async () => {
  const work = { ...device, cloudWork: { workId: 'work', teamId } }

  await expect(stockBinding(work, teamId, unexpected)).rejects.toMatchObject(unavailable)
  await expect(stockBinding(device, 'other', unexpected)).rejects.toMatchObject(unavailable)
  const boxes: AgentDevice['box'][] = [
    undefined,
    { provider: 'instabox', teamId },
    { provider: 'k8s', teamId },
    { provider: 'stock', teamId, retiredAt: new Date() },
  ]

  for (const box of boxes)
    await expect(stockBinding({ ...device, box }, teamId, unexpected)).rejects.toMatchObject(
      unavailable,
    )
})

test('a past success never bypasses a fresh refusal or invalid generation', async () => {
  const outcomes = [
    install,
    'suspended',
    'ended',
    null,
    { ...install, generation: 0 },
    { ...install, generation: NaN },
    { ...install, machineId: '' },
  ] as const
  let index = 0
  const next = () => Promise.resolve(outcomes[index++]!)

  await stockBinding(device, teamId, next)
  for (let i = 1; i < outcomes.length; i++)
    await expect(stockBinding(device, teamId, next)).rejects.toMatchObject(unavailable)
  expect(index).toBe(outcomes.length)
})

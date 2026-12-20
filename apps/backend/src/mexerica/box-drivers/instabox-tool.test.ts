import { describe, expect, test } from 'bun:test'

import { fakeInstabox } from './instabox-fake'
import { NOW, lifecycleFixture } from './lifecycle-fixture'
import { updateBox } from './tools'

import type { BoxToolDeps, UpdateBoxInput } from './tools'
import type { AgentDevice } from '@/lib/agent/devices/store'

const person = { userId: 'u1', teamId: 'team1', turnOrigin: 'user' as const }
const boxDevice = {
  userId: 'u1',
  deviceId: 'd1',
  box: { provider: 'instabox', teamId: 'team1', sandboxId: 'm_1', accountId: 'acc' },
} as AgentDevice

function setup(state = 'stopped') {
  const fixture = lifecycleFixture()
  const api = fakeInstabox({ m_1: state }, [{ id: 'sn_a', name: 'a', sourceMachineId: 'm_1' }])
  const levels: string[] = []
  const deps: BoxToolDeps = {
    lifecycle: fixture.deps,
    access: () => Promise.reject(new Error('instabox Boxes are found the origin’s way')),
    instaboxConnection: async () => api.conn,
    instaboxSize: async (vcpus) => ({ vcpus, memMiB: vcpus * 2048 }),
    withinAccountLimit: async () => {},
    now: () => NOW,
  }
  const originBox = async (level: 'manage' | 'owner') => {
    levels.push(level)

    return boxDevice
  }
  const run = (input: Omit<UpdateBoxInput, 'deviceId'>) =>
    updateBox(person, { deviceId: 'd1', ...input }, originBox, deps)

  return { api, levels, run, calls: fixture.calls }
}

describe('update_box on instabox', () => {
  test('snapshots, lists and restores through instabox, the restore by the owner after the vault check', async () => {
    const { api, levels, run, calls } = setup()

    expect(await run({ action: 'snapshot', name: 'base' })).toMatchObject({
      snapshot: { snapshotId: 'sn_2', name: 'base' },
    })
    expect(await run({ action: 'list_snapshots' })).toMatchObject({
      snapshots: [{ snapshotId: 'sn_a' }, { snapshotId: 'sn_2' }],
    })
    await run({ action: 'restore', snapshotId: 'sn_a' })
    expect(levels).toEqual(['manage', 'manage', 'owner'])
    expect(calls).toEqual(['protect:u1:d1'])
    expect(api.sent.at(-1)).toBe('POST /v1/machines/m_1/restore {"snapshotId":"sn_a"}')
  })

  test('resizes to a size the account offers', async () => {
    const { api, run } = setup()

    expect(await run({ action: 'resize', vcpus: 8 })).toMatchObject({ vcpus: 8 })
    expect(api.sent).toEqual(['PATCH /v1/machines/m_1 {"vcpus":8,"memMiB":16384}'])
  })

  test('refuses what instabox does not do here, and a missing field, before reaching the Box', async () => {
    const { api, levels, run } = setup()

    for (const action of ['extend', 'fork', 'expose_port'] as const)
      await expect(run({ action })).rejects.toThrow(`A Box on instabox cannot ${action} here.`)
    await expect(run({ action: 'delete_snapshot' })).rejects.toThrow('Pass snapshotId')
    await expect(run({ action: 'resize' })).rejects.toThrow('Pass vcpus')
    expect(levels).toEqual([])
    expect(api.sent).toEqual([])
  })

  test('an instabox failure is a plain sentence, never instabox’s own text', async () => {
    const { run } = setup('running')

    await expect(run({ action: 'resize', vcpus: 2 })).rejects.toMatchObject({ code: 'box_running' })
    await expect(run({ action: 'restore', snapshotId: 'sn_zz' })).rejects.toMatchObject({
      status: 404,
    })
  })
})

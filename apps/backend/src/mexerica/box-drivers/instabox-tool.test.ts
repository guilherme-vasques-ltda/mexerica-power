import { describe, expect, test } from 'bun:test'

import { fakeInstabox } from './instabox-fake'
import { NOW, lifecycleFixture } from './lifecycle-fixture'
import { updateBox } from './tools'

import type { BoxCardRequest } from './approval'
import type { BoxToolDeps, UpdateBoxInput } from './tools'
import type { AgentDevice } from '@/lib/agent/devices/store'
import type { CardOutcome } from '@/mexerica/computer-access/access-card'

const person = {
  userId: 'u1',
  teamId: 'team1',
  sessionId: 's1',
  turnOrigin: 'user' as const,
  turnHuman: true as const,
}
const boxDevice = {
  userId: 'u1',
  deviceId: 'd1',
  label: 'Box one',
  box: { provider: 'instabox', teamId: 'team1', sandboxId: 'm_1', accountId: 'acc' },
} as AgentDevice

function setup(
  state = 'stopped',
  answer: CardOutcome = 'approved',
  limit = true,
  device: AgentDevice = boxDevice,
) {
  const fixture = lifecycleFixture()
  const api = fakeInstabox({ m_1: state }, [{ id: 'sn_a', name: 'a', sourceMachineId: 'm_1' }], {
    m_1: 2,
  })
  const levels: string[] = []
  const cards: BoxCardRequest[] = []
  const spends: unknown[] = []
  const deps: BoxToolDeps = {
    lifecycle: fixture.deps,
    access: () => Promise.reject(new Error('instabox Boxes are found the origin’s way')),
    instaboxConnection: async () => api.conn,
    instaboxSize: async (vcpus) => ({ vcpus, memMiB: vcpus * 2048 }),
    withinAccountLimit: async (_ctx, _provider, _action, spend) => {
      spends.push(spend)

      return limit
    },
    boxAccounts: async () => [],
    countAccountUse: async () => {},
    card: async (_ctx, request) => {
      cards.push(request)

      return answer
    },
    role: async () => 'ADMINISTRATOR',
    now: () => NOW,
  }
  const originBox = async (level: 'manage' | 'owner') => {
    levels.push(level)

    return device
  }
  const run = (input: Omit<UpdateBoxInput, 'deviceId'>) =>
    updateBox(person, { deviceId: 'd1', ...input }, originBox, deps)

  return { api, levels, run, cards, spends, calls: fixture.calls, deps }
}

describe('update_box on instabox', () => {
  test('a different account after the person confirmed cannot receive a restore', async () => {
    const { deps, api, cards, calls } = setup()
    const read = async () =>
      cards.length ? { ...boxDevice, box: { ...boxDevice.box!, accountId: 'changed' } } : boxDevice

    await expect(
      updateBox(person, { deviceId: 'd1', action: 'restore', snapshotId: 'sn_a' }, read, deps),
    ).rejects.toMatchObject({ status: 409 })
    expect(calls).toEqual([])
    expect(api.sent.some((line) => line.includes('/restore'))).toBe(false)
  })

  test('snapshots, lists and restores through instabox, the restore by the owner after the vault check', async () => {
    const { api, levels, run, calls } = setup()

    expect(await run({ action: 'snapshot', name: 'base' })).toMatchObject({
      snapshot: { snapshotId: 'sn_2', name: 'base' },
    })
    expect(await run({ action: 'list_snapshots' })).toMatchObject({
      snapshots: [{ snapshotId: 'sn_a' }, { snapshotId: 'sn_2' }],
    })
    await run({ action: 'restore', snapshotId: 'sn_a' })
    expect(levels).toEqual(['manage', 'manage', 'owner', 'owner'])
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

    await expect(run({ action: 'delete_snapshot', snapshotId: 'sn_zz' })).rejects.toMatchObject({
      status: 404,
    })
    await expect(run({ action: 'restore', snapshotId: 'sn_zz' })).rejects.toMatchObject({
      status: 404,
    })
  })

  test('restore and delete_snapshot change nothing until the person says yes on the card', async () => {
    for (const answer of ['rejected', 'unanswered'] as const) {
      const { api, run, cards, calls } = setup('stopped', answer)

      await expect(run({ action: 'restore', snapshotId: 'sn_a' })).rejects.toMatchObject({
        code: 'box_not_approved',
      })
      await expect(run({ action: 'delete_snapshot', snapshotId: 'sn_a' })).rejects.toMatchObject({
        code: 'box_not_approved',
      })
      expect(cards).toEqual([
        { action: 'restore', deviceId: 'd1', box: 'Box one', snapshot: 'sn_a' },
        { action: 'delete_snapshot', deviceId: 'd1', box: 'Box one', snapshot: 'sn_a' },
      ])
      expect(calls).toEqual([])
      expect(api.sent).toEqual([])
    }
  })

  test('a restore from another machine’s snapshot is refused before the card and the vault', async () => {
    const { run, cards, calls } = setup()

    await expect(run({ action: 'restore', snapshotId: 'sn_zz' })).rejects.toMatchObject({
      status: 404,
    })
    expect(cards).toEqual([])
    expect(calls).toEqual([])
  })

  test('resize shuts a paused or running Box down first, as instabox resizes only then', async () => {
    for (const [state, sent] of [
      ['suspended', ['POST /v1/machines/m_1/start', 'POST /v1/machines/m_1/stop']],
      ['running', ['POST /v1/machines/m_1/stop']],
    ] as const) {
      const { api, run, cards } = setup(state)

      expect(await run({ action: 'resize', vcpus: 4 })).toMatchObject({ vcpus: 4, done: true })
      expect(cards).toEqual([])
      expect(api.sent).toEqual([...sent, 'PATCH /v1/machines/m_1 {"vcpus":4,"memMiB":8192}'])
    }
  })

  test('resize weighs what grows from the vCPUs the machine has now, not those it was created with', async () => {
    const created8 = { ...boxDevice, box: { ...boxDevice.box, vcpus: 8 } } as AgentDevice
    const { run, spends } = setup('stopped', 'approved', true, created8)

    await run({ action: 'resize', vcpus: 4 })
    expect(spends).toEqual([{ vcpus: 2, accountId: 'acc' }])
  })

  test('with no account limit in place, resize asks on the card and a no leaves the Box as it is', async () => {
    const { api, run, cards } = setup('running', 'rejected', false)

    await expect(run({ action: 'resize', vcpus: 4 })).rejects.toMatchObject({
      code: 'box_not_approved',
    })
    expect(cards).toEqual([{ action: 'resize', deviceId: 'd1', box: 'Box one', detail: '4 vCPU' }])
    expect(api.sent).toEqual([])
  })
})

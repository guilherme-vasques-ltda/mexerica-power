import { describe, expect, test } from 'bun:test'

import { fakeInstabox } from './instabox-fake'
import {
  deleteMachineSnapshot,
  listMachineSnapshots,
  resizeMachine,
  restoreMachine,
  snapshotMachine,
} from './instabox-actions'

const mine = { id: 'sn_a', name: 'mine', sourceMachineId: 'm_1' }
const theirs = { id: 'sn_b', name: 'theirs', sourceMachineId: 'm_2' }

describe('instabox Box actions', () => {
  test('a snapshot is saved from the machine under the name given', async () => {
    const api = fakeInstabox({ m_1: 'running' })

    const saved = await snapshotMachine(api.conn, 'm_1', 'before-upgrade')

    expect(saved).toMatchObject({ snapshotId: 'sn_1', name: 'before-upgrade' })
    expect(api.sent).toEqual(['POST /v1/machines/m_1/snapshots {"name":"before-upgrade"}'])
  })

  test('lists only the snapshots of its own machine', async () => {
    const api = fakeInstabox({ m_1: 'running' }, [mine, theirs])

    expect((await listMachineSnapshots(api.conn, 'm_1')).map((s) => s.snapshotId)).toEqual(['sn_a'])
  })

  test('deletes its own snapshot and refuses another machine’s or an unknown one', async () => {
    const api = fakeInstabox({ m_1: 'running' }, [mine, theirs])

    await expect(deleteMachineSnapshot(api.conn, 'm_1', 'sn_b')).rejects.toMatchObject({
      status: 404,
    })
    await expect(deleteMachineSnapshot(api.conn, 'm_1', 'sn_x')).rejects.toMatchObject({
      status: 404,
    })
    expect(api.sent).toEqual([])
    await deleteMachineSnapshot(api.conn, 'm_1', 'sn_a')
    expect(api.sent).toEqual(['DELETE /v1/snapshots/sn_a'])
    expect(api.snapshots.map((s) => s.id)).toEqual(['sn_b'])
  })

  test('restores only from one of its own snapshots', async () => {
    const api = fakeInstabox({ m_1: 'running' }, [mine, theirs])

    await expect(restoreMachine(api.conn, 'm_1', 'sn_b')).rejects.toMatchObject({ status: 404 })
    expect(api.sent).toEqual([])
    await restoreMachine(api.conn, 'm_1', 'sn_a')
    expect(api.sent).toEqual(['POST /v1/machines/m_1/restore {"snapshotId":"sn_a"}'])
  })

  test('resizes a stopped machine and refuses a running one', async () => {
    const running = fakeInstabox({ m_1: 'running' })
    const size = { vcpus: 8, memMiB: 16384 }

    await expect(resizeMachine(running.conn, 'm_1', size)).rejects.toMatchObject({
      status: 409,
      code: 'box_running',
    })
    expect(running.sent).toEqual([])

    const stopped = fakeInstabox({ m_1: 'stopped' })

    await resizeMachine(stopped.conn, 'm_1', size)
    expect(stopped.sent).toEqual(['PATCH /v1/machines/m_1 {"vcpus":8,"memMiB":16384}'])
  })

  test('an instabox refusal comes back as an error, not as done', async () => {
    const api = fakeInstabox({})

    await expect(resizeMachine(api.conn, 'm_9', { vcpus: 2, memMiB: 4096 })).rejects.toThrow()
  })
})

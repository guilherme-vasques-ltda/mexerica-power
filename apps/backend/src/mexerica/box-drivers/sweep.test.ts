import { describe, expect, test } from 'bun:test'

import { NOW, lifecycleFixture, machine } from './lifecycle-fixture'
import { endCloudMachines, resumeCloudMachine, sweepExpiredCloudMachines } from './lifecycle'

const past = new Date(NOW.getTime() - 1)
const unjoined = (id: string, extra: Parameters<typeof machine>[0] = {}) =>
  machine({ _id: id, machineId: id, deviceId: undefined, joinTokenRef: undefined, ...extra })

describe('cloud machine sweep', () => {
  test('ends each expired machine, logs one that fails and goes on', async () => {
    const { deps, machines, logged, calls } = lifecycleFixture({ failing: ['bad'] })

    await machines.insert(unjoined('old', { expiresAt: past }))
    await machines.insert(unjoined('bad', { expiresAt: past }))
    await machines.insert(unjoined('later', { expiresAt: new Date(NOW.getTime() + 60_000) }))
    await machines.insert(unjoined('lasting', { ephemeral: false }))

    expect(await sweepExpiredCloudMachines(deps, NOW)).toBe(1)
    expect(calls.toSorted((a, b) => a.localeCompare(b))).toEqual(['destroy:bad', 'destroy:old'])
    expect(logged).toEqual(['mexerica.cloud_machine.end_failed'])
    expect(
      (await machines.listTeam('team1')).map((m) => m._id).sort((a, b) => a.localeCompare(b)),
    ).toEqual(['bad', 'lasting', 'later'])
  })

  test('a full batch of failures does not keep the machines after it waiting', async () => {
    const failing = ['a1', 'a2', 'a3', 'a4']
    const { deps, machines, calls } = lifecycleFixture({ failing })

    for (const id of [...failing, 'z-ok']) await machines.insert(unjoined(id, { expiresAt: past }))

    expect(await sweepExpiredCloudMachines(deps, NOW, 2)).toBe(1)
    expect(calls).toEqual(['destroy:a1', 'destroy:a2', 'destroy:a3', 'destroy:a4', 'destroy:z-ok'])
  })

  test('a machine whose end failed earlier is tried again, even before it expires', async () => {
    const { deps, machines, calls } = lifecycleFixture()

    await machines.insert(unjoined('m1', { ephemeral: false }))
    await machines.markEnding('m1', NOW)
    expect(await sweepExpiredCloudMachines(deps, NOW)).toBe(1)
    expect(calls).toEqual(['destroy:m1'])
  })
})

describe('ending a team or a person’s machines', () => {
  test('one that fails does not stop the others, and the failures come back', async () => {
    const { deps, machines, calls } = lifecycleFixture({ failing: ['bad'] })
    const rows = [unjoined('bad'), unjoined('ok')]

    for (const row of rows) await machines.insert(row)
    const failures = await endCloudMachines(deps, rows)

    expect(failures).toHaveLength(1)
    expect(calls).toEqual(['destroy:bad', 'destroy:ok'])
    expect((await machines.listTeam('team1')).map((m) => m._id)).toEqual(['bad'])
  })
})

describe('cloud machine resume', () => {
  test('starts the machine and its host again with the server’s environment', async () => {
    const { deps, calls } = lifecycleFixture()

    await resumeCloudMachine(deps, machine({ expiresAt: new Date(NOW.getTime() + 1) }), NOW)
    expect(calls).toEqual(['resume:m1:https://backend.example.test'])
  })

  test('the host command follows the driver’s platform', async () => {
    const commands: string[] = []
    const record = (command: string) => {
      commands.push(command)
    }

    for (const macos of [false, true]) {
      const { deps } = lifecycleFixture({
        driver: { macos, resume: async (_ref, host) => record(host.command) },
      })

      await resumeCloudMachine(deps, machine(), NOW)
    }
    expect(commands[0]).toContain('systemctl')
    expect(commands[1]).toContain('launchctl')
    expect(commands[1]).not.toContain('systemctl')
  })

  test('a driver that cannot resume says so', async () => {
    const { deps } = lifecycleFixture({ driver: { resume: undefined } })

    await expect(resumeCloudMachine(deps, machine(), NOW)).rejects.toMatchObject({
      code: 'box_action_unsupported',
    })
  })

  test('a machine being deleted does not start again', async () => {
    const { deps, calls } = lifecycleFixture()

    await expect(resumeCloudMachine(deps, machine({ endingAt: NOW }), NOW)).rejects.toMatchObject({
      code: 'box_ending',
    })
    expect(calls.some((call) => call.startsWith('resume:'))).toBe(false)
  })

  test('an expired machine is ended instead of resumed', async () => {
    const { deps, calls, machines } = lifecycleFixture()
    const expired = machine({ expiresAt: NOW })

    await machines.insert(expired)
    await expect(resumeCloudMachine(deps, expired, NOW)).rejects.toMatchObject({
      code: 'box_expired',
    })
    expect(calls).toContain('destroy:m1')
    expect(calls.some((call) => call.startsWith('resume:'))).toBe(false)
    expect(await machines.listTeam('team1')).toEqual([])
  })
})

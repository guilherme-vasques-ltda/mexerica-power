// The suite every box driver passes against a fake of its provider's API (E1..E6): the machine's
// life as the provider sees it, with no real machine ever ordered. Pause and resume are checked
// only on a driver that declares them.
import { describe, expect, test } from 'bun:test'

import type { BoxDriver, CloudMachineState } from './types'

/** What a test double of a provider's API says about the machines it holds. */
export type FakeProviderServer = {
  /** Undefined for a machine it never had. */
  machineState: (machineId: string) => CloudMachineState | undefined
  /** Whether the computer's host is running on the machine. */
  hostRunning: (machineId: string) => boolean
}

const host = { command: 'start-host', envs: { NUPHOS_API_URL: 'https://backend.example.test' } }

export function driverContract(driver: BoxDriver, server: FakeProviderServer): void {
  describe(`box driver contract: ${driver.provider}`, () => {
    test('declares its provider and flags, and pause only with resume', () => {
      expect(driver.provider).toMatch(/^[a-z0-9-]+$/)
      expect(['instabox', 'k8s']).not.toContain(driver.provider)
      for (const flag of [driver.ephemeral, driver.macos, driver.desktop])
        expect(typeof flag).toBe('boolean')
      if (driver.pause) expect(driver.resume).toBeDefined()
    })

    test('creates a running machine whose host runs', async () => {
      const machine = await driver.create({ label: 'Contract', host })

      expect(machine.machineId).toBeTruthy()
      expect(server.machineState(machine.machineId)).toBe('running')
      expect(await driver.state(machine)).toBe('running')
      expect(server.hostRunning(machine.machineId)).toBe(true)
    })

    test.if(Boolean(driver.pause && driver.resume))(
      'pauses, then resumes with its host running',
      async () => {
        const machine = await driver.create({ label: 'Contract', host })

        await driver.pause?.(machine)
        expect(server.machineState(machine.machineId)).toBe('paused')
        expect(await driver.state(machine)).toBe('paused')
        await driver.resume?.(machine, host)
        expect(server.machineState(machine.machineId)).toBe('running')
        expect(await driver.state(machine)).toBe('running')
        expect(server.hostRunning(machine.machineId)).toBe(true)
      },
    )

    test('destroys a machine, and destroying it again still says it is gone', async () => {
      const machine = await driver.create({ label: 'Contract', host })

      expect(await driver.destroy(machine)).toBe(true)
      expect(server.machineState(machine.machineId) ?? 'gone').toBe('gone')
      expect(await driver.state(machine)).toBe('gone')
      expect(await driver.destroy(machine)).toBe(true)
    })

    test('says a machine it never had is gone', async () => {
      expect(await driver.state({ machineId: 'never-created' })).toBe('gone')
    })
  })
}

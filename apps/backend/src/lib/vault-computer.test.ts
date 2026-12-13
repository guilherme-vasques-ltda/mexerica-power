// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { AppError } from '@/lib/errors'

import { addComputerToVault, offerComputerKey } from './vault-computer'

import type { VaultComputerDeps } from './vault-computer'

// Run with: cd apps/backend && bun test src/lib/vault-computer.test.ts

const KEY = Buffer.alloc(32, 7).toString('base64')

function deps(overrides: Partial<VaultComputerDeps> = {}) {
  const calls = { commands: [] as string[], added: [] as unknown[] }
  const value: VaultComputerDeps = {
    computer: async (actorId) => {
      if (actorId !== 'aaaaaaaaaaaaaaaaaaaaaaaa')
        throw new AppError(403, 'device_manage_required', 'no')

      return { userId: actorId, deviceId: 'box-1', label: 'Build box' }
    },
    run: async (_actor, _team, _device, command) => {
      calls.commands.push(command)

      return { status: 'ok', result: { stdout: `${KEY}\n`, stderr: '', exitCode: 0 } }
    },
    addVaultDevice: async (...args) => {
      calls.added.push(args)

      return {
        id: 'd1',
        name: 'Build box',
        publicKey: KEY,
        state: 'pending',
        computer: true,
        createdAt: '',
      }
    },
    ownerKey: async () => null,
    ...overrides,
  }

  return { value, calls }
}

const actor = 'aaaaaaaaaaaaaaaaaaaaaaaa'

describe('addComputerToVault', () => {
  test('an isolated Box can offer only its approved host key, never a worker response', async () => {
    const host = {
      ownerId: actor,
      installationId: 'installation',
      credentialHash: 'fixture',
      publicKey: Buffer.alloc(32, 2).toString('base64'),
      active: false,
    }
    const { calls, value } = deps({
      computer: async () => ({
        userId: actor,
        deviceId: 'isolated',
        label: 'Isolated',
        box: {
          provider: 'instabox',
          teamId: 'team',
          credentialScope: 'engine-restricted',
          engineHost: host,
        },
      }),
    })

    await expect(addComputerToVault(actor, 'team', 'isolated', value)).rejects.toThrow()
    host.active = true
    await expect(addComputerToVault(actor, 'other', 'isolated', value)).rejects.toThrow()
    await addComputerToVault(actor, 'team', 'isolated', value)
    expect(calls.commands).toEqual([])
    expect(calls.added).toEqual([
      [actor, 'Isolated', host.publicKey, { userId: actor, deviceId: 'isolated' }],
    ])
  })

  test('the computer makes the key; only its public key is registered, linked to it', async () => {
    const { value, calls } = deps()

    expect(await addComputerToVault(actor, 't1', 'box-1', value)).toMatchObject({
      state: 'pending',
    })
    expect(calls.commands).toHaveLength(1)
    expect(calls.commands[0]).toEndWith(
      `"$HOME/.local/share/mexerica/bin/nuphos" vault keygen --user ${actor}`,
    )
    expect(calls.added).toEqual([[actor, 'Build box', KEY, { userId: actor, deviceId: 'box-1' }]])
  })

  test('Desktop runs no command: the key its owner approved for it is offered', async () => {
    const own = Buffer.alloc(32, 9).toString('base64')
    const asked: unknown[] = []
    const { value, calls } = deps({
      ownerKey: async (computer) => {
        asked.push(computer)

        return own
      },
    })

    await addComputerToVault(actor, 't1', 'box-1', value)
    expect(asked).toEqual([{ userId: actor, deviceId: 'box-1' }])
    expect(calls.commands).toEqual([])
    expect(calls.added).toEqual([[actor, 'Build box', own, { userId: actor, deviceId: 'box-1' }]])
  })

  test('a long computer name is cut to what a vault device name holds', async () => {
    const { value, calls } = deps({
      computer: async () => ({ userId: actor, deviceId: 'box-1', label: `  ${'x'.repeat(80)}` }),
    })

    await addComputerToVault(actor, 't1', 'box-1', value)
    expect((calls.added[0] as string[])[1]).toBe('x'.repeat(64))
  })

  test('a blank computer name falls back to its device id', async () => {
    const { value, calls } = deps({
      computer: async () => ({ userId: actor, deviceId: 'box-1', label: '   ' }),
    })

    await addComputerToVault(actor, 't1', 'box-1', value)
    expect((calls.added[0] as string[])[1]).toBe('box-1')
  })

  test('a user id that could read as an option never reaches the shell', async () => {
    const { value, calls } = deps({
      computer: async () => ({ userId: 'owner', deviceId: 'box-1', label: 'Build box' }),
    })

    expect(await addComputerToVault('-rf', 't1', 'box-1', value).catch((e) => e.status)).toBe(400)
    expect(calls.commands).toEqual([])
  })

  test('nothing runs for someone who may not run commands there', async () => {
    const denied = deps()

    await expect(
      addComputerToVault('bbbbbbbbbbbbbbbbbbbbbbbb', 't1', 'box-1', denied.value),
    ).rejects.toMatchObject({ status: 403 })
    expect(denied.calls.commands).toEqual([])
  })

  test("another person's computer, even with shell access and a Desktop key, registers nothing", async () => {
    const { value, calls } = deps({
      computer: async () => ({
        userId: 'bbbbbbbbbbbbbbbbbbbbbbbb',
        deviceId: 'box-1',
        label: 'Build box',
      }),
      ownerKey: async () => KEY,
    })

    await expect(addComputerToVault(actor, 't1', 'box-1', value)).rejects.toMatchObject({
      status: 403,
    })
    expect(calls.added).toEqual([])
    expect(calls.commands).toEqual([])
  })

  test('an offline computer, an old CLI or a malformed key registers nothing', async () => {
    for (const run of [
      async () => ({ status: 'device_disconnected' as const }),
      async () => ({
        status: 'ok' as const,
        result: { stdout: '', stderr: 'unrecognized subcommand', exitCode: 2 },
      }),
      async () => ({
        status: 'ok' as const,
        result: { stdout: 'not a key', stderr: '', exitCode: 0 },
      }),
    ]) {
      const { value, calls } = deps({ run })

      expect(await addComputerToVault(actor, 't1', 'box-1', value).catch((e) => e.status)).toBe(409)
      expect(calls.added).toEqual([])
    }
  })
  test('a computer without key generation is told about the Mexerica CLI', async () => {
    const { value } = deps({
      run: async () => ({
        status: 'ok' as const,
        result: { stdout: '', stderr: "unrecognized subcommand 'vault'", exitCode: 2 },
      }),
    })

    expect(await addComputerToVault(actor, 't1', 'box-1', value).catch((e) => e.message)).toBe(
      'The computer could not make a vault key. Link its Mexerica Desktop to the vault or provision the private Mexerica CLI there.',
    )
  })

  test.skipIf(process.platform === 'win32')(
    'never uses the official CLI when the private binary is absent or aliased',
    async () => {
      const home = mkdtempSync(path.join(tmpdir(), 'vault command '))
      const officialBin = path.join(home, '.local', 'bin')
      const official = path.join(officialBin, 'nuphos')
      const priv = path.join(home, '.local', 'share', 'mexerica', 'bin')
      const sentinel = path.join(home, 'official-ran')

      try {
        mkdirSync(officialBin, { recursive: true })
        writeFileSync(official, `#!/bin/sh\ntouch "$HOME/official-ran"\nprintf '%s' '${KEY}'\n`, {
          mode: 0o700,
        })
        const { value, calls } = deps({
          run: async (_actor, _team, _device, command) => {
            const { status, stdout, stderr } = spawnSync('/bin/sh', ['-c', command], {
              encoding: 'utf8',
              env: { HOME: home, PATH: `${officialBin}:/usr/bin:/bin` },
            })

            return { status: 'ok', result: { exitCode: status ?? -1, stdout, stderr } }
          },
        })

        await expect(addComputerToVault(actor, 't1', 'box-1', value)).rejects.toMatchObject({
          status: 409,
        })
        mkdirSync(priv, { recursive: true })
        symlinkSync(official, path.join(priv, 'nuphos'))
        await expect(addComputerToVault(actor, 't1', 'box-1', value)).rejects.toMatchObject({
          status: 409,
        })
        expect(existsSync(sentinel)).toBe(false)
        expect(calls.added).toEqual([])
      } finally {
        rmSync(home, { recursive: true, force: true })
      }
    },
  )
})

describe('offerComputerKey', () => {
  test("a computer that joined waits in its owner's vault, linked to it", async () => {
    const added: unknown[] = []
    const device = await offerComputerKey(
      { userId: 'owner', deviceId: 'mac-1', label: 'Studio Mac' },
      KEY,
      {
        addVaultDevice: async (...args) => {
          added.push(args)

          return {
            id: 'd1',
            name: 'Studio Mac',
            publicKey: KEY,
            state: 'pending',
            computer: true,
            createdAt: '',
          }
        },
      },
    )

    expect(device).toMatchObject({ state: 'pending' })
    expect(added).toEqual([['owner', 'Studio Mac', KEY, { userId: 'owner', deviceId: 'mac-1' }]])
  })
})

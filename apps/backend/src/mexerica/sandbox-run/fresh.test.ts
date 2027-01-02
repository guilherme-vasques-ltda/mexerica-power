import { expect, test } from 'bun:test'

import { memory } from '@opencoredev/sandbox-sdk/memory'

import { runFresh } from './fresh'

import type { FreshDeps } from './fresh'
import type { Provider } from '@opencoredev/sandbox-sdk/provider'

const input = {
  userId: 'user',
  teamId: 'team',
  provider: 'e2b',
  updatedAt: new Date(),
  accountId: 'account',
  command: 'echo hello',
  timeoutMs: 3000,
}

function fixture() {
  const events: string[] = []
  const record = (event: string) => {
    events.push(event)
  }
  const fake = memory()
  const sdk: Provider = {
    ...fake,
    name: 'e2b',
    create: async (options) => {
      record('create')

      return fake.create(options)
    },
    exec: async (_id, step) => {
      record('exec')
      step.onChunk({ stream: 'stdout', text: 'hello' })

      return { exitCode: 7, timedOut: false }
    },
    close: async () => {
      record('close')
    },
  }
  const deps: FreshDeps = {
    role: async () => 'ADMINISTRATOR',
    reserve: async () => {
      record('reserve')

      return true
    },
    key: async (team, id, expected) => {
      record('key')
      expect([team, id, expected]).toEqual([
        input.teamId,
        input.accountId,
        { provider: input.provider, updatedAt: input.updatedAt },
      ])

      return 'fake'
    },
    sdk: () => sdk,
    machines: {
      insert: async (row) => {
        record('insert')
        expect(row).toMatchObject({
          ephemeral: true,
          sandboxTask: true,
          accountId: input.accountId,
        })
        expect(row.expiresAt!.getTime() - row.createdAt.getTime()).toBe(720000)
      },
      remove: async () => {
        record('remove')
      },
      setMachine: async () => {
        record('ordered')

        return true
      },
    },
    end: async () => {
      record('end')
    },
  }

  return { deps, sdk, events }
}

test('reserves and records the order, runs one command, closes and ends it', async () => {
  const { deps, events } = fixture()

  expect(await runFresh(input, deps)).toEqual({
    status: 'ok',
    result: { exitCode: 7, stdout: 'hello', stderr: '' },
  })
  expect(events).toEqual(['reserve', 'insert', 'key', 'create', 'ordered', 'exec', 'close', 'end'])
})

test('no order when limits refuse, role changes or the account was rotated', async () => {
  const { deps, events } = fixture()

  await runFresh(input, { ...deps, reserve: async () => false })
  let role = 0

  await runFresh(input, { ...deps, role: async () => (role++ ? 'EDITOR' : 'ADMINISTRATOR') })
  await runFresh(input, {
    ...deps,
    key: async () => {
      throw new Error('sensitive')
    },
  })
  expect(events).toEqual(['reserve', 'insert', 'remove', 'reserve', 'insert', 'remove'])
})

test('reports pending cleanup after a lost reply without exposing the failure or retrying', async () => {
  const { deps, sdk, events } = fixture()

  sdk.create = async () => {
    events.push('lost')
    throw new Error('sensitive')
  }
  deps.end = async () => {
    events.push('end')
    throw new Error('sensitive')
  }
  expect(await runFresh(input, deps)).toEqual({
    status: 'device_disconnected',
    cleanupPending: true,
  })
  expect(events.slice(-2)).toEqual(['lost', 'end'])
})

test('returns timeout and closes even when the command timed out', async () => {
  const { deps, sdk, events } = fixture()

  sdk.exec = async () => ({ timedOut: true, exitCode: null })
  expect(await runFresh(input, deps)).toEqual({ status: 'timeout' })
  expect(events.slice(-2)).toEqual(['close', 'end'])
})

test('shares a 64 KiB budget across both streams and reports a failed cleanup after success', async () => {
  const { deps, sdk } = fixture()

  sdk.exec = async (_id, step) => {
    step.onChunk({ stream: 'stdout', text: 'x'.repeat(65533) })
    step.onChunk({ stream: 'stderr', text: 'a🍊' })

    return { timedOut: false, exitCode: 0 }
  }
  deps.end = async () => {
    throw new Error('sensitive')
  }
  const result = await runFresh(input, deps)

  expect(result.cleanupPending).toBe(true)
  if (result.status !== 'ok') throw new Error('Expected command output.')
  expect(result.result.stdout).toHaveLength(65533)
  expect(result.result.stderr).toBe('a')
})

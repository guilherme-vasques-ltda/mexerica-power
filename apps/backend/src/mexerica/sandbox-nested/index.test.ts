import { expect, test } from 'bun:test'

import { clientCall, nestedAllowed } from './command'
import { nestedBinding, runNested } from './index'

import type { AgentDevice } from '@/lib/agent/devices/store'

const computer = { userId: 'manager', teamId: 'team', deviceId: 'device' }
const device: AgentDevice = {
  userId: 'owner',
  deviceId: computer.deviceId,
  label: 'VPS',
  platform: 'linux',
  allowLocalExec: true,
  box: { provider: 'stock', teamId: computer.teamId },
  createdAt: new Date(),
  updatedAt: new Date(),
}
const expectedStockBinding = 'checked-generation'
const request = {
  ...computer,
  expectedStockBinding,
  command: "echo 'hello'\n$(uname) `id` >&2",
  timeoutMs: 40_000,
}
const deps: NonNullable<Parameters<typeof nestedBinding>[1]> = {
  member: async () => 'EDITOR',
  manage: async () => device,
  binding: async () => expectedStockBinding,
  online: async (owner, id) => owner === device.userId && id === device.deviceId,
  dispatch: async (_actor, _device, command, options) => {
    expect(clientCall(command)?.command).toEndWith('client.mjs probe')
    expect(options).toEqual({ teamId: computer.teamId, expectedStockBinding })

    return { status: 'ok', result: { stdout: 'mexerica-sandbox-v1', stderr: '', exitCode: 0 } }
  },
}

test('an online, authorized stock computer needs the installed broker', async () => {
  expect(await nestedBinding(computer, deps)).toBe(expectedStockBinding)
  expect(
    await nestedBinding(computer, {
      ...deps,
      dispatch: async () => ({
        status: 'ok',
        result: { stdout: 'old version', stderr: '', exitCode: 0 },
      }),
    }),
  ).toBeNull()
  expect(
    await nestedBinding(computer, { ...deps, dispatch: async () => ({ status: 'timeout' }) }),
  ).toBeNull()
})

test('an offline or suspended install, another kind of device, and revoked access never probe', async () => {
  let calls = 0
  const dispatch: typeof deps.dispatch = async () => {
    calls++

    return { status: 'unsupported' }
  }
  const changes: Partial<typeof deps>[] = [
    { member: async () => null },
    {
      manage: async () => {
        throw new Error('revoked')
      },
    },
    { manage: async () => ({ ...device, allowLocalExec: false }) },
    { manage: async () => ({ ...device, box: undefined }) },
    {
      binding: async () => {
        throw new Error('suspended')
      },
    },
    { online: async () => false },
  ]

  for (const change of changes)
    expect(await nestedBinding(computer, { ...deps, ...change, dispatch })).toBeNull()
  expect(calls).toBe(0)
})

test('only encoded stdin reaches the fixed client, with the approved generation and deadline', async () => {
  const answer = await runNested(request, async (actor, id, call, options) => {
    const rendered = clientCall(call)
    const text = rendered?.command ?? ''

    expect(rendered?.timeoutMs).toBe(25_000)
    expect(actor).toBe(computer.userId)
    expect(id).toBe(computer.deviceId)
    expect(options).toEqual({ teamId: computer.teamId, expectedStockBinding })
    expect(text).not.toContain('uname')
    expect(text).not.toContain('docker')
    expect(text).toEndWith('client.mjs run 20000')
    expect(text).toContain("'" + Buffer.from(request.command).toString('base64') + "'")

    return {
      status: 'ok',
      result: { stdout: 'hello', stderr: 'mexerica-sandbox-v1 result\nworld', exitCode: 17 },
    }
  })

  expect(answer).toEqual({
    status: 'ok',
    result: { stdout: 'hello', stderr: 'world', exitCode: 17 },
  })
})

test('no fallback, shell output or replay on a missing broker, timeout or disconnect', async () => {
  let calls = 0

  for (const [stderr, status] of [
    ['untrusted', 'unsupported'],
    ['mexerica-sandbox-v1 timeout', 'timeout'],
  ] as const) {
    expect(
      await runNested(request, async () => {
        calls++

        return { status: 'ok', result: { stdout: 'hidden', stderr, exitCode: 1 } }
      }),
    ).toEqual({ status })
  }
  expect(
    await runNested(request, async () => {
      calls++

      return { status: 'device_disconnected' }
    }),
  ).toEqual({ status: 'device_disconnected' })
  expect(calls).toBe(3)
})

test('bad input never opens a stream', async () => {
  for (const change of [
    { expectedStockBinding: '' },
    { command: '  ' },
    { command: 'x\0y' },
    { command: '界'.repeat(17_000) },
    { timeoutMs: 0 },
    { timeoutMs: Infinity },
    { timeoutMs: 1.2 },
  ])
    expect(await runNested({ ...request, ...change })).toEqual({ status: 'unsupported' })
})

test('the operator can opt a stock machine into just the broker', () => {
  const closed = { ...device, allowLocalExec: false }
  const allowed = new Set([device.deviceId])

  expect(nestedAllowed(closed, allowed)).toBe(true)
  expect(nestedAllowed(closed, new Set())).toBe(false)
  expect(nestedAllowed({ ...closed, box: undefined }, allowed)).toBe(false)
  expect(nestedAllowed({ ...closed, platform: 'darwin' }, allowed)).toBe(false)
})

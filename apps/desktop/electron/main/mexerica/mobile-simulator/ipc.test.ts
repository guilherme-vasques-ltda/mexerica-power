// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { before, test, mock } from 'node:test'

import { MobileSimulatorFailure } from './errors.ts'
import { adbDevicesText, avdListText, simctlDevicesJson } from './__fixtures__/outputs.ts'
import { createMobileSimulator } from './service.ts'

import type { CommandSpec, Runner } from './commands.ts'
import type {
  createMobileSimulatorHandlers as CreateHandlers,
  sanitizeDetail as SanitizeDetail,
} from './ipc.ts'
import type { ResolvedTools } from './tools.ts'
import type { IpcMainInvokeEvent } from 'electron'

const UDID = '8B1F6D3C-2A4E-4F70-9C11-6D2E3A4B5C6D'
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

let auth: AbortController
let checkTeam: (team: string) => Promise<unknown>
let createMobileSimulatorHandlers: typeof CreateHandlers
let sanitizeDetail: typeof SanitizeDetail

before(async () => {
  mock.module('../../../agent/http.ts', {
    namedExports: {
      agentAccount: () =>
        Promise.resolve({ api: 'https://example.invalid', userId: 'user', signal: auth.signal }),
    },
  })
  mock.module('../../../account-request.ts', {
    namedExports: {
      stillCurrent: (account: { signal: AbortSignal }) => {
        if (account.signal.aborted) throw new Error('account changed')
      },
    },
  })
  mock.module('../../../consent.ts', {
    namedExports: { requireMainProcessConsent: () => Promise.resolve() },
  })
  mock.module('../../local-ipc-owner.ts', {
    namedExports: {
      owner: (ipcEvent: IpcMainInvokeEvent) => {
        if (!ipcEvent.senderFrame) throw new Error('Invalid origin')

        return ipcEvent.sender
      },
    },
  })
  mock.module('../../../project-workspaces/service.ts', {
    namedExports: {
      projectScope: () => 'scope',
      verifyTeam: (_account: unknown, team: string) => checkTeam(team),
      worktreesFor: () => [],
    },
  })
  ;({ createMobileSimulatorHandlers, sanitizeDetail } = await import('./ipc.ts'))
})

const READY: ResolvedTools = {
  diagnosis: { ios: 'ready', android: 'ready' },
  xcrun: 'xcrun',
  adb: 'adb',
  emulator: 'emulator',
}

function event() {
  const page = Object.assign(new EventEmitter(), { isDestroyed: () => false })

  return { page, ipc: { sender: page, senderFrame: {} } as unknown as IpcMainInvokeEvent }
}

function listFixture(spec: CommandSpec): string | null {
  if (spec.args.includes('--json')) return simctlDevicesJson
  if (spec.args[0] === '-list-avds') return avdListText
  if (spec.args[0] === 'devices') return adbDevicesText

  return null
}

function fixture(answer: (spec: CommandSpec) => Buffer | MobileSimulatorFailure = () => PNG) {
  const calls: CommandSpec[] = []
  const runner: Runner = (spec) => {
    calls.push(spec)
    const listed = listFixture(spec)
    const result = listed ? Buffer.from(listed) : answer(spec)

    if (result instanceof MobileSimulatorFailure) return Promise.reject(result)

    return Promise.resolve({ stdout: result, stderr: Buffer.alloc(0) })
  }
  const logs: MobileSimulatorFailure[] = []
  const service = createMobileSimulator({
    platform: 'darwin',
    locate: () => Promise.resolve(READY),
    runner,
  })
  const handlers = createMobileSimulatorHandlers(service, (error) => logs.push(error))

  return { handlers, calls, logs }
}

test('rejects unauthorized origins and teams before entering any simulator handler', async () => {
  auth = new AbortController()
  checkTeam = () => Promise.reject(new Error('Team forbidden'))
  let executed = false
  const { handlers, calls } = fixture(() => {
    executed = true

    return PNG
  })
  const request = handlers['mobile-simulator:list']

  await assert.rejects(request({} as IpcMainInvokeEvent, 'other-team', null), /origin/)
  const { ipc } = event()

  await assert.rejects(request(ipc, 'other-team', null), /forbidden/)
  assert.equal(executed, false)
  assert.equal(calls.length, 0)
})

test('invalid renderer input returns invalid-input without running any command', async () => {
  auth = new AbortController()
  checkTeam = () => Promise.resolve([])
  const { handlers, calls, logs } = fixture()
  const { ipc } = event()

  assert.deepEqual(
    await handlers['mobile-simulator:screenshot'](ipc, 'team', { deviceId: 'android:; rm' }),
    { ok: false, error: 'invalid-input' },
  )
  assert.deepEqual(
    await handlers['mobile-simulator:boot'](ipc, 'team', {
      deviceId: `ios:${UDID}`,
      ownerId: '-o',
    }),
    { ok: false, error: 'invalid-input' },
  )
  assert.deepEqual(
    await handlers['mobile-simulator:input'](ipc, 'team', {
      deviceId: 'android:emulator-5554',
      input: { type: 'text', text: '$(x)' },
    }),
    { ok: false, error: 'invalid-input' },
  )
  assert.deepEqual(await handlers['mobile-simulator:appearance'](ipc, 'team', null as never), {
    ok: false,
    error: 'invalid-input',
  })
  assert.deepEqual(
    await handlers['mobile-simulator:release'](ipc, 'team', { ownerId: 'bad\nid' }),
    { ok: false, error: 'invalid-input' },
  )
  assert.equal(calls.length, 0)
  assert.ok(logs.every((error) => error.code === 'invalid-input'))
})

test('returns typed error codes without leaking command stderr to the renderer', async () => {
  auth = new AbortController()
  checkTeam = () => Promise.resolve([])
  const { handlers, logs } = fixture(
    () => new MobileSimulatorFailure('failed', 'private-stderr /Users/sample/Library'),
  )
  const { ipc } = event()
  const result = await handlers['mobile-simulator:screenshot'](ipc, 'team', {
    deviceId: 'android:emulator-5554',
  })

  assert.deepEqual(result, { ok: false, error: 'failed' })
  assert.equal(JSON.stringify(result).includes('private-stderr'), false)
  assert.equal(logs.length, 1)
  assert.equal(logs[0]?.detail?.includes('private-stderr'), true)
})

test('returns ok results after the guard passes and drops replies after logout', async () => {
  auth = new AbortController()
  checkTeam = () => Promise.resolve([])
  const { handlers } = fixture()
  const { ipc } = event()

  assert.deepEqual(await handlers['mobile-simulator:diagnose'](ipc, 'team', null), {
    ok: true,
    value: { ios: 'ready', android: 'ready' },
  })
  auth.abort()
  const { ipc: second } = event()

  await assert.rejects(handlers['mobile-simulator:diagnose'](second, 'team', null), /changed/i)
})

test('sanitizeDetail redacts the home directory and truncates long stderr', () => {
  assert.equal(
    sanitizeDetail('/Users/sample/Library/Logs/Simulator.log', '/Users/sample'),
    '~/Library/Logs/Simulator.log',
  )
  assert.equal(sanitizeDetail('x'.repeat(3000), '/Users/sample').length, 2000)
})

test('a page gone after boot releases the simulator owned by that tab', async () => {
  auth = new AbortController()
  checkTeam = () => Promise.resolve([])
  const { handlers, calls } = fixture()
  const { page, ipc } = event()
  const deviceId = `ios:${UDID}`

  assert.deepEqual(
    await handlers['mobile-simulator:boot'](ipc, 'team', { deviceId, ownerId: 'tab-1' }),
    { ok: true, value: true },
  )
  calls.length = 0
  page.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.ok(calls.some((spec) => spec.args[1] === 'shutdown' && spec.args[2] === UDID))
})

test('logging out releases simulators started under the old account', async () => {
  auth = new AbortController()
  checkTeam = () => Promise.resolve([])
  const { handlers, calls } = fixture()
  const { ipc } = event()
  const deviceId = `ios:${UDID}`

  assert.deepEqual(
    await handlers['mobile-simulator:boot'](ipc, 'team', { deviceId, ownerId: 'tab-1' }),
    { ok: true, value: true },
  )
  calls.length = 0
  auth.abort()
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.ok(calls.some((spec) => spec.args[1] === 'shutdown' && spec.args[2] === UDID))
})

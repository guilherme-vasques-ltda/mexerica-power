import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { Sandbox } from '@insforge/instabox-sdk'
import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'

import { config } from '@/config'
import { boxUpdateStatus, requestBoxUpdate } from '@/lib/claude-code-preview/box-update'
import { useAgentDeviceStore } from '@/lib/test/doubles/agent-devices-store'
import { useDb } from '@/lib/test/doubles/db'
import {
  BUS,
  HOST_BUS,
  HOST_SOCKET,
  HOST_UNIT,
  SECRET_SERVICE,
} from '@/mexerica/engine/box-isolation-policy'

import { pauseBox, resumeBox } from './box-instabox'

import type { AgentDevice } from './store'

const device: AgentDevice = {
  userId: 'owner',
  deviceId: 'device',
  label: 'Box',
  platform: 'linux',
  allowLocalExec: true,
  createdAt: new Date(0),
  updatedAt: new Date(0),
  box: {
    provider: 'instabox',
    teamId: 'team',
    sandboxId: 'machine',
    createdBy: 'owner',
    credentialScope: 'engine-restricted',
    engineHost: {
      ownerId: 'owner',
      active: true,
      installationId: 'installation',
      credentialHash: 'fixture-hash',
    },
  },
}

const calls: string[] = []
const saved = config.box.instabox
const savedUrl = config.agent.publicBackendUrl
let commandExit = 0
let transition = false

test('an isolated Box never offers or accepts an in-place host or agent update', async () => {
  const runtime = 'local_owner_device'

  expect(await boxUpdateStatus(runtime)).toBeUndefined()
  for (const target of ['runtime', 'all', 'codex'] as const)
    await expect(requestBoxUpdate('team', runtime, 'owner', target)).rejects.toMatchObject({
      code: 'runtime_not_managed',
    })
  expect(calls).toEqual([])
})

useAgentDeviceStore({
  getAgentDevice: async () => device,
  agentDevices: () => ({
    findOne: async () => (transition ? device : null),
    updateOne: async (
      _filter: unknown,
      update: { $set?: Record<string, unknown>; $unset?: Record<string, unknown> },
    ) => {
      if (update.$set?.['box.engineHost.transition']) {
        if (transition) return { matchedCount: 0 }
        transition = true
      }
      if ('box.engineHost.transition' in (update.$unset ?? {})) transition = false
      if (update.$set?.['box.engineHost.active'] === false) calls.push('disable')

      return { matchedCount: 1 }
    },
  }),
})
useDb({
  db: () => ({
    collection: () => ({
      deleteMany: async (filter: unknown) => {
        expect(filter).toEqual({ deviceId: device.deviceId })
        calls.push('revoke')
      },
    }),
  }),
})

beforeEach(() => {
  calls.length = 0
  commandExit = 0
  transition = false
  config.box.instabox = { apiKey: 'fixture' }
  config.agent.publicBackendUrl = 'https://public.example.invalid'
})

afterEach(() => {
  config.box.instabox = saved
  config.agent.publicBackendUrl = savedUrl
})

function sandbox(proof?: (command: string) => Promise<number | undefined>) {
  return spyOn(Sandbox, 'connect').mockResolvedValue({
    sandboxId: 'machine',
    commands: {
      run: async (command: string) => {
        calls.push('quiesce')

        return { exitCode: (await proof?.(command)) ?? commandExit }
      },
    },
    pause: async () => {
      calls.push('pause')
    },
  } as unknown as Sandbox)
}

test('requested isolation pause withdraws access before quiescing the host and pausing', async () => {
  const connect = sandbox()

  try {
    await pauseBox(device.userId, device.deviceId)
    expect(calls).toEqual(['disable', 'revoke', 'quiesce', 'pause'])
    expect(connect.mock.calls[0]?.[1]).toMatchObject({ resume: false })
  } finally {
    connect.mockRestore()
  }
})

test('resume cannot start the infrastructure while a requested pause is quiescing', async () => {
  const entered = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  const connect = sandbox(async () => {
    entered.resolve()
    await release.promise

    return commandExit
  })

  try {
    const pausing = pauseBox(device.userId, device.deviceId)

    await entered.promise
    try {
      await expect(resumeBox(device.userId, device.deviceId)).rejects.toMatchObject({
        code: 'box_busy',
      })
      expect(connect).toHaveBeenCalledTimes(1)
    } finally {
      release.resolve()
      await pausing
    }
  } finally {
    connect.mockRestore()
  }
})

test('requested isolation pause aborts if the guest cannot prove it stopped', async () => {
  const connect = sandbox()

  try {
    commandExit = 1
    await expect(pauseBox(device.userId, device.deviceId)).rejects.toMatchObject({
      code: 'box_unavailable',
    })
    expect(calls).toEqual(['disable', 'revoke', 'quiesce'])
  } finally {
    connect.mockRestore()
  }
})

test.each([
  'clean',
  'engine active',
  'secret service active',
  'bus active',
  'engine socket',
  'bus socket',
  'systemd job',
  'Pi service',
] as const)('requires a quiescent guest before pausing: %s', async (state) => {
  const dir = mkdtempSync(join(tmpdir(), 'box-stop-'))
  const hostSocket = join(dir, 'engine.sock')
  const busSocket = join(dir, 'bus')
  const socket =
    state === 'engine socket' || state === 'bus socket'
      ? Bun.listen({
          unix: state === 'engine socket' ? hostSocket : busSocket,
          socket: { data() {} },
        })
      : undefined
  const active = {
    'engine active': HOST_UNIT,
    'secret service active': SECRET_SERVICE,
    'bus active': BUS,
  } as Partial<Record<typeof state, string>>
  const job = state === 'systemd job' ? `printf '7 ${HOST_UNIT} start waiting\\n'` : 'return 0'
  const systemctl = [
    'systemctl() {',
    '  case "$2" in',
    '    stop) return 0 ;;',
    `    show) case "$4" in --property=ActiveState) if [[ "$5" = "${active[state] ?? ''}" ]]; then printf 'active\\n'; else printf 'inactive\\n'; fi ;; *) printf '0\\n'; esac ;;`,
    `    list-units) ${state === 'Pi service' ? "printf 'mexerica-box-pi@fixture.service\\n'" : 'return 0'} ;;`,
    `    list-jobs) ${job} ;;`,
    '    *) return 2 ;;',
    '  esac',
    '}',
  ].join('\n')
  const connect = sandbox(async (command) => {
    expect(command).toContain(`stop ${HOST_UNIT} ${SECRET_SERVICE} ${BUS}`)
    const script = command
      .split('\n')
      .slice(1, -1)
      .join('\n')
      .replaceAll(HOST_SOCKET, JSON.stringify(hostSocket))
      .replaceAll(HOST_BUS, JSON.stringify(busSocket))

    return Bun.spawnSync(['bash', '-c', `${systemctl}\n${script}`]).exitCode
  })

  try {
    const paused = pauseBox(device.userId, device.deviceId)

    if (state === 'clean') {
      await paused
      expect(calls).toEqual(['disable', 'revoke', 'quiesce', 'pause'])
    } else {
      await expect(paused).rejects.toMatchObject({ code: 'box_unavailable' })
      expect(calls).toEqual(['disable', 'revoke', 'quiesce'])
    }
  } finally {
    connect.mockRestore()
    socket?.stop()
    rmSync(dir, { recursive: true, force: true })
  }
})

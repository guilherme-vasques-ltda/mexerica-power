// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test, mock } from 'node:test'

const invocations: { channel: string; teamId: string; input: unknown }[] = []

mock.module('electron', {
  namedExports: {
    ipcRenderer: {
      invoke: (channel: string, teamId: string, input: unknown) => {
        invocations.push({ channel, teamId, input })

        return Promise.resolve({ ok: true, value: true })
      },
    },
  },
})

const { mobileSimulatorApi } = await import('./mobile-simulator-preload.ts')

test('preload forwards only mobile-simulator channels with team and input', async () => {
  const input = { deviceId: 'android:emulator-5554', ownerId: 'tab-1' }
  const result = await mobileSimulatorApi.mobileSimulator(
    'mobile-simulator:shutdown',
    'team-1',
    input,
  )

  assert.deepEqual(result, { ok: true, value: true })
  assert.deepEqual(invocations, [{ channel: 'mobile-simulator:shutdown', teamId: 'team-1', input }])
  await assert.rejects(
    mobileSimulatorApi.mobileSimulator('project-workspaces:list' as never, 'team-1', null as never),
    /Invalid mobile simulator channel/,
  )
  await assert.rejects(
    mobileSimulatorApi.mobileSimulator(
      'mobile-simulator:not-a-channel' as never,
      'team-1',
      null as never,
    ),
    /Invalid mobile simulator channel/,
  )
  assert.equal(invocations.length, 1)
})

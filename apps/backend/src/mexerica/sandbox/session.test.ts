import { expect, test } from 'bun:test'
import { runCommand, transferFile } from '@mexerica/sandbox'

import { sandboxBinding } from './binding'

import type { AgentDevice } from '@/lib/agent/devices/store'

for (const provider of ['boat', 'stock', 'instabox'] as const) {
  const binding = { provider, id: 'scope' }

  test(`${provider}: one command on the host, no bootstrap, guest files or replay`, async () => {
    const command = "echo 'olá'\nexit 17"
    const result = { stdout: '漢'.repeat(1024 * 1024), stderr: 'aviso\n', exitCode: 17 }
    const sent: string[] = []
    const outcome = await runCommand(binding, command, 5000, async (text) => {
      sent.push(text)

      return { status: 'ok', result }
    })

    expect(sent).toEqual([command])
    expect(outcome).toEqual({ status: 'ok', result })
  })

  test(`${provider}: a disconnect never retries and a new operation remains possible`, async () => {
    const calls: string[] = []

    for (const status of ['device_disconnected', 'unsupported', 'timeout'] as const) {
      const outcome = await runCommand(binding, 'write', 1000, async (text) => {
        calls.push(text)

        return { status }
      })

      expect(outcome).toEqual({ status })
    }
    expect(calls).toEqual(['write', 'write', 'write'])
  })

  test(`${provider}: the transfer keeps the host's result, including refusals`, async () => {
    let calls = 0
    const send = async () => {
      calls++

      return { error: 'vault_file' }
    }

    expect(await transferFile(binding, 'upload', send)).toEqual({ error: 'vault_file' })
    expect(await transferFile(binding, 'download', send)).toEqual({ error: 'vault_file' })
    expect(calls).toBe(2)
  })
}

test('personal machines and managed pods stay on their own transport', async () => {
  const device: AgentDevice = {
    userId: 'owner',
    deviceId: 'mac',
    platform: 'linux',
    label: 'Mac',
    allowLocalExec: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  }

  expect(await sandboxBinding(device, 'team')).toBeNull()
  expect(
    await sandboxBinding({ ...device, box: { provider: 'k8s', teamId: 'team' } }, 'team'),
  ).toBeNull()
})

import { join } from 'node:path'

import { expect, spyOn, test } from 'bun:test'

import { useByosGcp } from '@/lib/test/doubles/byos-gcp'

useByosGcp({ impersonateSa: async () => ({}) })

const handle = { teamId: 'team', serviceAccountEmail: 'test@example.test', projectId: 'one' }

test('loading Compute handlers leaves the Compute and OS Login SDKs unloaded', () => {
  // Check a fresh process so another suite using Google clients cannot affect the result.
  const probe = Bun.spawnSync(
    [
      process.execPath,
      '--no-env-file',
      '-e',
      `await import('./src/test-preload.ts')
       await import('./src/lib/byos/gcp-compute.ts')
       for (const sdk of ['@google-cloud/compute', '@google-cloud/os-login']) {
         if (require.cache[require.resolve(sdk)]) throw Error('Loaded on startup: ' + sdk)
       }`,
    ],
    { cwd: join(import.meta.dir, '../..'), env: { NODE_ENV: 'test' } },
  )

  expect(probe.exitCode, probe.stderr.toString()).toBe(0)
})

test('concurrent network and firewall reads use the project they were asked for', async () => {
  const { getGcpVpc, getGcpFirewall } = await import('@/lib/byos/gcp-compute')
  const { NetworksClient, FirewallsClient } = await import('@google-cloud/compute')
  const reply = (name: string) => async (): Promise<[{ name: string }, undefined, undefined]> => [
    { name },
    undefined,
    undefined,
  ]

  using vpc = spyOn(NetworksClient.prototype, 'get').mockImplementation(reply('lan'))
  using rule = spyOn(FirewallsClient.prototype, 'get').mockImplementation(reply('rule'))

  const [network, firewall] = await Promise.all([
    getGcpVpc(handle, 'lan'),
    getGcpFirewall({ ...handle, projectId: 'two' }, 'rule'),
  ])

  expect(network?.name).toBe('lan')
  expect(firewall?.name).toBe('rule')
  expect(vpc).toHaveBeenCalledWith({ project: 'one', network: 'lan' })
  expect(rule).toHaveBeenCalledWith({ project: 'two', firewall: 'rule' })
})

test('SSH keeps the instance-not-found error before OS Login is needed', async () => {
  const { getGceInstanceSshAccess } = await import('@/lib/byos/gcp-compute')
  const { InstancesClient } = await import('@google-cloud/compute')

  using instance = spyOn(InstancesClient.prototype, 'get').mockImplementation(async () => {
    throw Object.assign(new Error('missing'), { code: 5 })
  })

  await expect(getGceInstanceSshAccess(handle, 'zone', 'vm')).rejects.toMatchObject({
    status: 404,
    code: 'gce_instance_not_found',
  })
  expect(instance).toHaveBeenCalledWith({ project: 'one', zone: 'zone', instance: 'vm' })
})

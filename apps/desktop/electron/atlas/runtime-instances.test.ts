import assert from 'node:assert/strict'
import { test } from 'node:test'

for (const enabled of [false, true]) {
  test(`quota request with the Engine capability ${enabled ? 'on' : 'off'}`, async (t) => {
    const requests: string[] = []

    t.mock.module('./client.ts', {
      namedExports: {
        call: async (method: string, path: string) => {
          requests.push(`${method} ${path}`)

          return { quotas: [] }
        },
      },
    })
    t.mock.module('../../src/mexerica/availability.ts', {
      namedExports: { MEXERICA_ENGINE_ENABLED: enabled },
    })
    const moduleUrl = new URL('./runtime-instances.ts', import.meta.url)

    moduleUrl.searchParams.set('engine', String(enabled))
    const { listRuntimeQuotas } = (await import(
      moduleUrl.href
    )) as typeof import('./runtime-instances.ts')

    await listRuntimeQuotas('team/1')
    assert.deepEqual(requests, [
      `GET /teams/team%2F1/agent-runtimes/quota${enabled ? '?mexericaEngine=1' : ''}`,
    ])
  })
}

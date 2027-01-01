import { expect, test } from 'bun:test'

import { AppError } from '@/lib/errors'
import { useLocalRuntimeCatalog } from '@/lib/test/doubles/local-runtime-catalog'

import { boxAgentBusy } from './box-update'

let resolve: () => Promise<never>

useLocalRuntimeCatalog({ resolveLocalRuntimeEndpoint: () => resolve() })

test('an agent that does not answer lets an update go on and keeps a Box from pausing', async () => {
  resolve = async () => ({ url: 'ws://127.0.0.1:1', token: 'none' }) as never
  expect(await boxAgentBusy('team', 'runtime', 'owner')).toBe(false)
  expect(await boxAgentBusy('team', 'runtime', 'owner', true)).toBe(true)
})

test('an agent the server cannot ask runs nothing', async () => {
  resolve = () => Promise.reject(new AppError(409, 'runtime_not_installed', 'Not installed'))
  expect(await boxAgentBusy('team', 'runtime', 'owner', true)).toBe(false)
})

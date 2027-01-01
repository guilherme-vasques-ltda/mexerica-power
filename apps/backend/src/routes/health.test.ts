import { afterEach, expect, spyOn, test } from 'bun:test'

import * as lifecycle from '@/lib/lifecycle'

import { health } from './health'

const leaving = spyOn(lifecycle, 'isLeaving')

afterEach(() => leaving.mockReset())

test('readiness says no as soon as the server is leaving, while messages are still taken', async () => {
  leaving.mockReturnValue(true)

  expect((await health.request('/ready')).status).toBe(503)
  expect(lifecycle.isShuttingDown()).toBe(false)
})

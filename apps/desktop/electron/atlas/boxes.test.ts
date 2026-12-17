// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import { DEFAULT_API_URL } from '../api-endpoint.ts'

const calls: string[] = []
const bodies: unknown[] = []
const options: unknown[] = []
const metrics = {
  sampledAt: '2026-10-15T00:00:00Z',
  cpuPercent: 10,
  memory: { used: 1, total: 2 },
  disk: { used: 3, total: 4 },
}
const remote = {
  deviceId: 'box',
  label: 'Box',
  platform: 'linux',
  metricsStatus: 'stale',
  metricsReceivedAt: '2026-10-14T23:00:00Z',
  metrics,
}
const list = {
  devices: [{ deviceId: 'mac', label: 'Mac', platform: 'darwin' }, remote],
  boxAvailable: true,
}
let origin = DEFAULT_API_URL
let deviceResponse: unknown = list

mock.module('./client.ts', {
  namedExports: {
    call: async (_method: string, path: string, body?: unknown, opts?: unknown) => {
      calls.push(path)
      bodies.push(body)
      options.push(opts)

      return path.endsWith('/box-usage') ? { billingUrl: 'http://billing.test' } : deviceResponse
    },
  },
})
mock.module('../account-request.ts', {
  namedExports: {
    signedIn: async () => ({
      epoch: 1,
      api: origin,
      token: 'session-token',
      userId: 'u1',
      signal: new AbortController().signal,
    }),
    stillCurrent: () => {},
  },
})
const {
  bindInstaboxAccount,
  boxBillingPage,
  boxBillingSummary,
  createBox,
  listAgentDevices,
  resumeBox,
} = await import('./boxes.ts')

test('default and explicit false device lists do not request metrics', async () => {
  assert.deepEqual(await listAgentDevices(), list)
  assert.deepEqual(await listAgentDevices({ metrics: false }), list)
  assert.deepEqual(calls, ['/agent/devices', '/agent/devices'])
})

test("a device list shows the backend's readings, never this computer's own sample", async () => {
  const result = await listAgentDevices({ metrics: true })

  assert.equal(calls.at(-1), '/agent/devices?metrics=true')
  assert.deepEqual(result, list, 'another account may have registered this machine too')
})

test('Box IPC forwards optional metrics demand without changing the default', async () => {
  const { boxChannels } = await import('../main/channels-box.ts')

  await boxChannels['box:listDevices'](null, { metrics: true })
  assert.equal(calls.at(-1), '/agent/devices?metrics=true')
  await boxChannels['box:listDevices'](null, { metrics: true, teamId: 'team 1' })
  assert.equal(calls.at(-1), '/agent/devices?metrics=true&teamId=team+1')
  await boxChannels['box:listDevices']()
  assert.equal(calls.at(-1), '/agent/devices')
})

test('adding an agent posts once; removing one deletes it, waiting out a still-starting agent', async () => {
  const { boxChannels } = await import('../main/channels-box.ts')

  await boxChannels['box:createAgent'](null, 'box/1', 'team-1', 'codex')
  assert.equal(calls.at(-1), '/agent/devices/box%2F1/agents')
  assert.deepEqual(bodies.at(-1), { teamId: 'team-1', provider: 'codex' })
  assert.deepEqual(options.at(-1), { retry: false })
  await boxChannels['box:createAgent'](null, 'box/1', 'team-1', 'codex', 'Review')
  assert.deepEqual(bodies.at(-1), { teamId: 'team-1', provider: 'codex', label: 'Review' })
  await boxChannels['box:removeAgent'](null, 'box/1', 'team-1', 'uuid-1')
  assert.equal(calls.at(-1), '/agent/devices/box%2F1/agents/uuid-1?teamId=team-1')
  assert.deepEqual(options.at(-1), { retry: false, timeoutMs: 50_000 })
})

test('a plan Checkout for a subscribed team falls back to the portal; the summary is a GET', async (t) => {
  const requests: { url: string; method: string; auth: string }[] = []
  const answers: Record<string, [number, unknown]> = {
    checkout: [409, { error: 'already_subscribed' }],
    portal: [200, { url: 'https://portal.test' }],
    subscription: [200, { plan: null, invoices: [] }],
  }

  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    requests.push({
      url,
      method: init.method ?? 'GET',
      auth: (init.headers as Record<string, string>).Authorization ?? '',
    })
    const [status, body] = answers[url.split('/').pop() ?? ''] ?? [500, {}]

    return new Response(JSON.stringify(body), { status })
  })

  assert.deepEqual(await boxBillingPage('t1', 12), { url: 'https://portal.test' })
  assert.deepEqual(await boxBillingSummary('t1'), { plan: null, invoices: [] })
  assert.deepEqual(requests, [
    { url: 'http://billing.test/teams/t1/checkout', method: 'POST', auth: 'Bearer session-token' },
    { url: 'http://billing.test/teams/t1/portal', method: 'POST', auth: 'Bearer session-token' },
    {
      url: 'http://billing.test/teams/t1/subscription',
      method: 'GET',
      auth: 'Bearer session-token',
    },
  ])
})

test('only the approved HTTPS origin can enable new cloud operations', async (t) => {
  const fetchBilling = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ url: 'https://portal.test' }),
  )

  try {
    origin = 'https://api.example.test'
    deviceResponse = { ...list, boxCreationMode: 'isolated-v1', canCreateBox: true }
    assert.deepEqual(await listAgentDevices(), {
      ...list,
      boxAvailable: false,
      canCreateBox: true,
    })
    const before = calls.length

    await assert.rejects(createBox('Example', 'team'), /not available/)
    await assert.rejects(
      createBox('Example', 'team', undefined, undefined, undefined, 'isolated-v1'),
      /not available/,
    )
    await assert.rejects(bindInstaboxAccount('team', 'Example', 'fake-key'), /not available/)
    await assert.rejects(resumeBox('box', 'team'), /not available/)
    await assert.rejects(boxBillingPage('team', 4), /not available/)
    assert.equal(calls.length, before)
    assert.equal(fetchBilling.mock.callCount(), 0)
    assert.deepEqual(await boxBillingPage('team'), { url: 'https://portal.test' })

    origin = DEFAULT_API_URL
    deviceResponse = { ...list, boxAvailable: 'true' }
    assert.equal((await listAgentDevices()).boxAvailable, false)
    assert.equal((options.at(-1) as { noRedirect?: boolean }).noRedirect, true)
    deviceResponse = { boxAvailable: true }
    await assert.rejects(listAgentDevices(), /Invalid device list/)
    await assert.rejects(resumeBox('box', 'team'), /Invalid device list/)
    assert.equal(calls.at(-1), '/agent/devices')
  } finally {
    origin = DEFAULT_API_URL
    deviceResponse = list
  }
})

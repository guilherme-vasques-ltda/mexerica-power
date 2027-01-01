import assert from 'node:assert/strict'
import test from 'node:test'

import { createCloudCustomerApi } from './cloud-customer.ts'

test('an older server 404 becomes a hidden answer while offline stays an error', async () => {
  const legacy = createCloudCustomerApi(async (_method, _route, _body, options) => {
    options?.onHttpError?.(404)
    throw new Error('route not found')
  })

  assert.deepEqual(await legacy.read('team'), { kind: 'hidden' })

  const offline = createCloudCustomerApi(async () => {
    throw new Error('offline')
  })

  await assert.rejects(offline.read('team'), /offline/)
})

test('selected offers include audience, people and interval in the server read', async () => {
  let route = ''
  const api = createCloudCustomerApi(async (_method, requested) => {
    route = requested

    return { kind: 'unavailable', reason: 'stock' }
  })

  await api.read('team', { audience: 'business', people: 4, interval: 'year' })
  assert.equal(route, '/teams/team/mexerica-cloud?audience=business&people=4&interval=year')
})

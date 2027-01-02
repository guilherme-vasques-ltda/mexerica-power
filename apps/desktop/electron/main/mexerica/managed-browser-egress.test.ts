// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable sonarjs/no-hardcoded-ip -- fixtures for the destination policy */
import { strict as assert } from 'node:assert'
import { test } from 'node:test'

import { publicBrowserAddress } from './managed-browser-egress.ts'

const resolveAs =
  (...list: string[]) =>
  async () =>
    list.map((address) => ({ address, family: 4 }))

test('denies local, service and virtual network destinations', async () => {
  for (const ip of [
    '127.0.0.1',
    '10.1.2.3',
    '169.254.169.254',
    '168.63.129.16',
    '100.64.0.1',
    '192.168.3.1',
    '0.0.0.0',
    '::ffff:127.0.0.1',
    'ff00::1',
  ])
    await assert.rejects(publicBrowserAddress('fixture.example', resolveAs(ip)))
  for (const host of ['localhost', 'service', 'metadata.google.internal', 'test.local.', '::1'])
    await assert.rejects(publicBrowserAddress(host, resolveAs('93.184.216.34')))
})

test('connects to one resolved address and denies mixed public and private answers', async () => {
  assert.equal(
    await publicBrowserAddress('fixture.example', resolveAs('93.184.216.34')),
    '93.184.216.34',
  )
  await assert.rejects(
    publicBrowserAddress('fixture.example', resolveAs('93.184.216.34', '127.0.0.1')),
  )
})

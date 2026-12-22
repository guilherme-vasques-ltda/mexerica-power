/* eslint-disable sonarjs/no-hardcoded-ip -- documentation and private-range addresses are the test data */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { isPrivateAddress, pinLookup, resolvePublic } from './transport.ts'

describe('the address a connection is pinned to', () => {
  it('takes the first address when every one is public', async () => {
    const pin = await resolvePublic('api.exemplo.com', () =>
      Promise.resolve([
        { address: '93.184.216.34', family: 4 },
        { address: '2606:2800:220:1:248:1893:25c8:1946', family: 6 },
      ]),
    )

    assert.deepEqual(pin, { address: '93.184.216.34', family: 4 })
  })

  it('refuses a name with no address or with any private one', async () => {
    assert.equal(await resolvePublic('a.exemplo.com', () => Promise.resolve([])), null)
    for (const address of [
      '127.0.0.1',
      '10.1.2.3',
      '192.168.0.9',
      '172.20.0.1',
      '169.254.1.1',
      '::1',
      'fd00::1',
      '::ffff:10.0.0.1',
    ])
      assert.equal(isPrivateAddress(address), true, address)
    assert.equal(
      await resolvePublic('a.exemplo.com', () =>
        Promise.resolve([
          { address: '93.184.216.34', family: 4 },
          { address: '10.0.0.5', family: 4 },
        ]),
      ),
      null,
    )
  })

  it('answers the connection with the checked address whatever it asks', () => {
    const lookup = pinLookup({ address: '93.184.216.34', family: 4 })
    const seen: unknown[][] = []

    lookup('other-name.example.com', {}, (...args) => void seen.push(args))
    lookup('other-name.example.com', { all: true }, (...args) => void seen.push(args))
    assert.deepEqual(seen[0], [null, '93.184.216.34', 4])
    assert.deepEqual(seen[1], [null, [{ address: '93.184.216.34', family: 4 }]])
  })
})

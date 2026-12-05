import { describe, expect, test } from 'bun:test'

import { bucketLookup } from './bucket-lookup'

import type { LookupAddress } from 'node:net'

const answer = (addresses: string[]) => () =>
  Promise.resolve(addresses.map((address): LookupAddress => ({ address, family: 4 })))

function look(host: string, addresses: string[]) {
  return new Promise<{ error: NodeJS.ErrnoException | null; address: string }>((resolve) => {
    bucketLookup(answer(addresses))(host, {}, (error, address) => {
      resolve({ error, address: address as string })
    })
  })
}

describe('the lookup of a person’s bucket', () => {
  test('a public name passes, pinned to what it resolved to', async () => {
    expect(await look('bucket.example.com', ['93.184.216.34'])).toEqual({
      error: null,
      address: '93.184.216.34',
    })
  })

  test('a name with any private address behind it is refused', async () => {
    const { error } = await look('bucket.example.com', ['93.184.216.34', '10.0.0.5'])

    expect(error?.code).toBe('EACCES')
  })

  test('local names and private literals are refused before any lookup', async () => {
    for (const host of ['localhost', 'nas.local', '127.0.0.1', '169.254.169.254', '::1'])
      expect((await look(host, ['93.184.216.34'])).error?.code).toBe('EACCES')
  })
})

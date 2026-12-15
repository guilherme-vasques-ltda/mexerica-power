import { expect, test } from 'bun:test'

import { forwardOrdinaryMcp } from './ordinary-transport'

import type { PinnedRequestInput, ResolvedTarget } from '@/lib/net/safe-outbound'

const target = { hostname: 'mcp.example', address: '192.0.2.5', family: 4 } as ResolvedTarget

test('a revocation during DNS reaches the final guard and not the socket', async () => {
  const steps: string[] = []
  let active = true

  await expect(
    forwardOrdinaryMcp(
      'https://mcp.example/rpc',
      { body: '{}' },
      () => {
        steps.push('guard')

        return Promise.resolve(active)
      },
      {
        resolve: async () => {
          steps.push('DNS')
          await Promise.resolve()
          active = false

          return target
        },
        request: () => {
          steps.push('socket')

          return Promise.resolve(new Response())
        },
      },
    ),
  ).rejects.toThrow()
  expect(steps).toEqual(['DNS', 'guard'])
})

test('the final guard can only reject, and the dial uses the address already pinned', async () => {
  const sent: PinnedRequestInput[] = []

  await forwardOrdinaryMcp(
    'https://mcp.example/rpc',
    { body: '{}', headers: { Accept: 'application/json' } },
    () => Promise.resolve(true),
    {
      resolve: () => Promise.resolve(target),
      request: (input) => {
        sent.push(input)

        return Promise.resolve(new Response())
      },
    },
  )
  expect(sent).toHaveLength(1)
  expect(sent[0]?.target).toBe(target)
  expect(sent[0]?.headers.get('accept-encoding')).toBe('identity')
  expect(sent[0]?.body).toBe('{}')
})

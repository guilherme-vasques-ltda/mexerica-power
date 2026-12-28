import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import type { MintlifySearchState } from '../../types/mcp-servers'

let role = 'ADMINISTRATOR'
let servers: { id: string; name: string; mintlifySearch?: MintlifySearchState }[] = []
let mode = 'unset'

mock.module('../../hooks/useTeamRole', () => ({ useTeamRole: () => role }))
mock.module('@tanstack/react-query', () => ({
  useQuery: ({ enabled }: { enabled: boolean }) => ({ data: enabled ? servers : undefined }),
}))
mock.module('../../lib/query/client', () => ({ queryClient: {} }))
mock.module('../../lib/query/mcp-servers', () => ({ mcpServersQuery: () => ({}) }))
mock.module('../connection-policy-labels', () => ({ levelLabel: () => 'Read' }))
mock.module('../use-connection-policies', () => ({
  useConnectionPolicies: (_team: string, _bot: string, enabled: boolean) =>
    enabled
      ? {
          connections: [
            { connection: 'c', service: 'mintlify_search', name: 'Ready', policy: { mode } },
          ],
        }
      : undefined,
}))

const { MintlifyBotNotice } = await import('./MintlifyBotNotice')
const text = () =>
  renderToStaticMarkup(createElement(MintlifyBotNotice, { teamId: 't', botId: 'b' })).replaceAll(
    /<[^<>]*>/gu,
    ' ',
  )

test('says why a Mintlify server is missing for the Bot, and what to do', () => {
  mode = 'selected'
  for (const [state, words] of [
    ['header', 'Remove the header'],
    ['address', 'use https://www.mintlify.com/docs/mcp'],
    ['off', 'off on this server'],
  ] as const) {
    servers = [{ id: '1', name: 'Docs', mintlifySearch: state }]
    assert.ok(text().includes('Docs'))
    assert.ok(text().includes(words), state)
  }
  servers = [
    { id: '1', name: 'Docs', mintlifySearch: 'ready' },
    { id: '2', name: 'Other' },
  ]
  assert.equal(text(), '')
})

test('a server ready for the search asks for permission until one is chosen', () => {
  servers = []
  mode = 'unset'
  assert.ok(text().includes('Choose “Read” below'))
  mode = 'none'
  assert.equal(text(), '')
})

test('a member, who cannot change servers, reads nothing', () => {
  mode = 'unset'
  servers = [{ id: '1', name: 'Docs', mintlifySearch: 'header' }]
  role = 'EDITOR'
  assert.equal(text(), '')
})

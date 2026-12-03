import assert from 'node:assert/strict'

import { onlineManager, QueryClient } from '@tanstack/react-query'
import { afterEach, mock, test } from 'bun:test'

const template = {
  id: 'vendas-e-pedidos',
  version: '1.0.0',
  name: 'Vendoca',
  author: 'Mexerica',
  official: true,
  featured: false,
  category: 'Vendas',
  avatar: 'vendoca',
  summary: 'Organiza pedidos e orçamentos.',
  highlights: ['a', 'b'],
  examples: ['a', 'b'],
  integrations: [],
}

mock.module('../../api', () => ({
  api: { agentListBotTemplates: () => Promise.resolve([template]) },
}))

const { botTemplatesQuery } = await import('./botTemplates')

afterEach(() => onlineManager.setOnline(true))

test('the bundled catalog loads while the network is down', async () => {
  onlineManager.setOnline(false)
  const client = new QueryClient()
  const loaded = await Promise.race([
    client.fetchQuery(botTemplatesQuery()),
    new Promise((resolve) => setTimeout(() => resolve('paused'), 1000)),
  ])

  assert.notEqual(loaded, 'paused')
  assert.deepEqual(
    (loaded as { id: string; role: string }[]).map(({ id, role }) => ({ id, role })),
    [{ id: 'vendas-e-pedidos', role: 'vendoca' }],
  )
})

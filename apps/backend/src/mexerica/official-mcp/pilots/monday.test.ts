import { expect, test } from 'bun:test'

import { checkBody } from '../policy'

import { monday as provider } from './monday'

function run(name: string, args: Record<string, unknown> = {}, scopes = provider.scopes) {
  const request = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }

  return checkBody(provider, new TextEncoder().encode(JSON.stringify(request)), [], scopes)
}

test('monday.com routes only selected actions as writes', () => {
  expect(run('get_board_info')).toEqual({ allowed: true, calls: 1 })
  for (const name of ['create_item', 'change_item_column_values']) {
    expect(run(name)).toEqual({ allowed: true, calls: 1, writes: true })
  }
  for (const name of ['all_monday_api', 'execute_graphql', 'delete_item'])
    expect(run(name).allowed).toBe(false)
  expect(run('all_monday_api', { query: 'mutation' }).allowed).toBe(false)
})

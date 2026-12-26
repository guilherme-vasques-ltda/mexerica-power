import { expect, test } from 'bun:test'

import { checkBody } from '../policy'

import { basecamp as provider } from './basecamp'

function run(name: string, args: Record<string, unknown> = {}, scopes = provider.scopes) {
  const request = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }

  return checkBody(provider, new TextEncoder().encode(JSON.stringify(request)), [], scopes)
}

test('Basecamp routes only selected actions as writes', () => {
  expect(run('list_projects')).toEqual({ allowed: true, calls: 1 })
  for (const name of ['create_todo', 'complete_todo']) {
    expect(run(name)).toEqual({ allowed: true, calls: 1, writes: true })
    expect(run(name, {}, ['mcp', 'read']).allowed).toBe(false)
  }
  for (const name of ['delete_todo', 'create_webhook', 'create_chatbot'])
    expect(run(name).allowed).toBe(false)
  expect(run('create_todo', { assignee_ids: [1] }).allowed).toBe(false)
})

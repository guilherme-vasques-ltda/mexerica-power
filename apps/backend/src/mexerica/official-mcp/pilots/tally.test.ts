import { expect, test } from 'bun:test'

import { checkBody } from '../policy'

import { tally as provider } from './tally'

function run(name: string, args: Record<string, unknown> = {}, scopes = provider.scopes) {
  const request = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }

  return checkBody(provider, new TextEncoder().encode(JSON.stringify(request)), [], scopes)
}

test('Tally routes only selected actions as writes', () => {
  expect(run('list_workspaces')).toEqual({ allowed: true, calls: 1 })
  for (const name of [
    'create_new_form',
    'set_form_title',
    'create_blocks',
    'configure_blocks',
    'update_text',
  ]) {
    expect(run(name)).toEqual({ allowed: true, calls: 1, writes: true })
    expect(run(name, {}, []).allowed).toBe(false)
  }
  for (const name of [
    'publish_form',
    'fetch_submissions',
    'delete_submissions',
    'delete_forms',
    'update_settings',
  ])
    expect(run(name).allowed).toBe(false)
  expect(run('create_webhook').allowed).toBe(false)
})

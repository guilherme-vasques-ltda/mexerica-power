import { expect, test } from 'bun:test'

import { checkBody } from '../policy'

import { beehiiv as provider } from './beehiiv'

function run(name: string, args: Record<string, unknown> = {}, scopes = provider.scopes) {
  const request = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }

  return checkBody(provider, new TextEncoder().encode(JSON.stringify(request)), [], scopes)
}

test('beehiiv routes only selected actions as writes', () => {
  expect(run('list_publications')).toEqual({ allowed: true, calls: 1 })
  for (const name of ['save_post', 'edit_post_content']) {
    expect(run(name)).toEqual({ allowed: true, calls: 1, writes: true })
    expect(run(name, {}, ['read']).allowed).toBe(false)
  }
  for (const name of ['schedule_post', 'send_post', 'publish_post', 'edit_post'])
    expect(run(name).allowed).toBe(false)
  expect(run('save_post', { override_scheduled_at: 'tomorrow' }).allowed).toBe(false)
  expect(run('edit_post_content', { publish: true }).allowed).toBe(false)
  expect(run('edit_post_content', { publish: false }).allowed).toBe(true)
})

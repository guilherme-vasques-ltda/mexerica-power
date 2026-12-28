import { expect, test } from 'bun:test'

import { checkBody } from '../policy'

import { granola as provider } from './granola'

function run(name: string, args: Record<string, unknown> = {}, scopes = provider.scopes) {
  const request = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }

  return checkBody(provider, new TextEncoder().encode(JSON.stringify(request)), [], scopes)
}

test('Granola routes only selected actions as writes', () => {
  expect(run('search_meetings')).toEqual({ allowed: true, calls: 1 })
  for (const name of ['update_meeting_title', 'add_note_to_folder', 'remove_note_from_folder']) {
    expect(run(name)).toEqual({ allowed: true, calls: 1, writes: true })
    expect(run(name, {}, []).allowed).toBe(false)
  }
  for (const name of [
    'get_meeting_transcript',
    'share_meeting',
    'delete_meeting',
    'switch_workspace',
  ])
    expect(run(name).allowed).toBe(false)
  expect(run('get_meeting_attachment').allowed).toBe(false)
})

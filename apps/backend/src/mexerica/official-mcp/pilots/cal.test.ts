import { expect, test } from 'bun:test'

import { checkBody } from '../policy'

import { cal as provider } from './cal'

function run(name: string, args: Record<string, unknown> = {}, scopes = provider.scopes) {
  const request = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }

  return checkBody(provider, new TextEncoder().encode(JSON.stringify(request)), [], scopes)
}

test('Cal.com routes only selected actions as writes', () => {
  expect(run('get_availability')).toEqual({ allowed: true, calls: 1 })
  for (const name of ['create_booking', 'reschedule_booking']) {
    expect(run(name)).toEqual({ allowed: true, calls: 1, writes: true })
  }
  for (const name of ['cancel_booking', 'add_contact', 'add_booking_guests', 'call_api_operation'])
    expect(run(name).allowed).toBe(false)
  expect(provider.endpoint).toEndWith('?toolsets=bookings,availability')
  expect(run('create_booking', { guests: ['extra'] }).allowed).toBe(false)
})

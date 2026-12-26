import { expect, test } from 'bun:test'

import { checkBody } from '../policy'

import { mailchimp as provider } from './mailchimp'

function run(name: string, args: Record<string, unknown> = {}, scopes = provider.scopes) {
  const request = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }

  return checkBody(provider, new TextEncoder().encode(JSON.stringify(request)), [], scopes)
}

test('Mailchimp routes only selected actions as writes', () => {
  expect(run('mailchimp_get_lists')).toEqual({ allowed: true, calls: 1 })
  for (const name of [
    'mailchimp_post_campaigns',
    'mailchimp_patch_campaigns_id',
    'mailchimp_put_campaigns_id_content',
  ]) {
    expect(run(name)).toEqual({ allowed: true, calls: 1, writes: true })
    expect(run(name, {}, ['campaigns:read', 'reports:read']).allowed).toBe(false)
  }
  for (const name of [
    'mailchimp_post_campaigns_id_actions_send',
    'mailchimp_post_campaigns_id_actions_schedule',
    'mailchimp_post_campaigns_id_actions_test',
    'mailchimp_execute_tool',
  ])
    expect(run(name).allowed).toBe(false)
  expect(provider.scopes).not.toContain('campaigns:send')
  expect(run('mailchimp_post_campaigns', {}, ['campaigns:update']).allowed).toBe(false)
})

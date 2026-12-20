// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { detailText, offeredServices, providerNames, targetText } from './model.ts'
import { pluginRequest } from './request.ts'

import type { Provider } from './contract.ts'

test('a newer server lists Cloudroom in services and this app offers it', () => {
  assert.deepEqual(
    offeredServices({ providers: ['capy', 'devin'], services: ['capy', 'devin', 'cloudroom'] }),
    ['capy', 'devin', 'cloudroom'],
  )
  assert.equal(providerNames.cloudroom, 'Cloudroom')
})

test('an older server without services keeps the services it always offered', () => {
  assert.deepEqual(offeredServices({ providers: ['capy', 't3'] }), ['capy', 't3'])
})

test('a service this app does not know yet is left out instead of breaking the page', () => {
  assert.deepEqual(
    offeredServices({ providers: ['capy'], services: ['capy', 'later' as Provider] }),
    ['capy'],
  )
})

test('connecting Cloudroom sends the address, workspace, agent and token to the server', () => {
  const { body } = pluginRequest('team', {
    kind: 'connect',
    name: 'Checkout',
    target: {
      provider: 'cloudroom',
      project: 'checkout',
      endpoint: 'https://core.example.test',
      agent: 'codex',
    },
    token: 'test-token',
    grants: { bot: 'status' },
  })

  assert.deepEqual(body, {
    kind: 'connect',
    name: 'Checkout',
    target: {
      provider: 'cloudroom',
      project: 'checkout',
      agent: 'codex',
      endpoint: 'https://core.example.test',
    },
    token: 'test-token',
    grants: { bot: 'status' },
  })
})

test('a Cloudroom card shows the workspace and address, never the token', () => {
  assert.equal(
    targetText({
      provider: 'cloudroom',
      project: 'checkout',
      endpoint: 'https://core.example.test',
    }),
    'checkout · https://core.example.test',
  )
})

test('the Cloudroom confirmation is shown in the app language, not as the server wrote it', () => {
  const cloudroom = { provider: 'cloudroom', project: 'checkout' } as const
  const server =
    'Cloudroom: credencial válida. O espaço de trabalho e o agente serão verificados no envio.'

  assert.equal(
    detailText({ detail: server, target: cloudroom }),
    'Cloudroom: the key works. The workspace and the execution provider are checked when work is sent.',
  )
  assert.equal(
    detailText({ detail: 'Cursor note', target: { provider: 'cursor', project: 'p' } }),
    'Cursor note',
  )
})

test('every request tells the server which services this app can show', () => {
  assert.equal(
    pluginRequest('team', { kind: 'list' }).path,
    '/mexerica-plugins/team?services=capy,devin,cursor,paradev,t3,cloudroom',
  )
})

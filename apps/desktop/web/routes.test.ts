import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

// @ts-expect-error -- plain JavaScript, run by Node alone
import { current, LIST, ownHeaders } from './routes.mjs'

const committed = JSON.parse(readFileSync(LIST as string, 'utf8')) as {
  passed: string[]
  refused: Record<string, string[]>
}

void test('the list the server enforces is what the page’s code asks for', () => {
  const { list, stale } = current() as { list: typeof committed; stale: string[] }

  assert.deepEqual(stale, [], 'a family no longer in the code leaves web/routes-rules.mjs')
  assert.deepEqual(committed, list, 'run `node web/routes.mjs` in apps/desktop')
})

void test('no route that makes a credential or another way in is on the list', () => {
  for (const route of [
    'POST /auth/cli-tokens',
    'POST /auth/device/token',
    'POST /auth/devices/join',
    'POST /agent/devices/join-tokens',
    'POST /auth/native/session',
    'POST /auth/native/session/redeem',
    'POST /auth/email/verify-code',
    'POST /auth/password/sign-in',
    'POST /auth/mfa/verify',
    'PUT /agent/devices/:deviceId/agents/vault-token',
    'GET /teams/:teamId/github-installations/:installationId/token',
    'GET /teams/:teamId/onprem-clusters/:clusterId/kubeconfig',
    'POST /vault/devices',
    'POST /auth/mfa/passkeys',
    'POST /teams/:teamId/agent-runtimes/:runtimeId/login',
    'POST /teams/:teamId/migration/export',
    'PUT /mexerica-vault/password',
    'PUT /teams/:teamId/mexerica-projects/notes/key',
    'GET /teams/:teamId/runtime-terminal/:sessionId',
  ])
    assert.ok(!committed.passed.includes(route), route)
  assert.ok(committed.passed.every((route) => !route.includes('/admin/')))
})

void test('every header of ours the page’s code names is passed on, sent back or kept out', () => {
  const lists = JSON.parse(
    readFileSync(new URL('passed-headers.json', `file://${LIST as string}`), 'utf8'),
  ) as { sent: string[]; back: string[]; never: string[] }
  const known = new Set([...lists.sent, ...lists.back, ...lists.never])
  const named = (ownHeaders as () => string[])()

  assert.ok(named.includes('x-atlas-locale'))
  assert.deepEqual(
    named.filter((name) => !known.has(name)),
    [],
    'add it to web-server/passed-headers.json: sent, back or never',
  )
  assert.ok(lists.never.every((name) => !lists.sent.includes(name)))
})

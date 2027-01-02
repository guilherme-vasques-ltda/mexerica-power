import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

// @ts-expect-error -- plain JavaScript, run by Node alone
import { LIST } from './routes.mjs'
// @ts-expect-error -- plain JavaScript, run by Node alone
import { ADDED, REFUSED } from './routes-rules.mjs'

const committed = JSON.parse(readFileSync(LIST as string, 'utf8')) as {
  passed: string[]
  refused: Record<string, string[]>
}

// These fail for safety alone. A list behind the code is `node web/routes.mjs --check`'s to say.
void test('no route the rules refuse is on the list', () => {
  const rules = Object.values(REFUSED as Record<string, RegExp[]>).flat()
  const byHand = new Set(ADDED as string[])

  assert.deepEqual(
    committed.passed.filter((key) => !byHand.has(key) && rules.some((rule) => rule.test(key))),
    [],
  )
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
    'POST /teams/:teamId/agent-runtimes/:runtimeId/sign-in-requests',
    'POST /teams/:teamId/migration/export',
    'PUT /mexerica-vault/password',
    'PUT /teams/:teamId/mexerica-projects/notes/key',
    'POST /teams/:teamId/mexerica-cloud-work/keys',
    'GET /teams/:teamId/runtime-terminal/:sessionId',
    'GET /agent/devices/:deviceId/runtime-tunnel',
    'POST /teams/:teamId/gcp-projects/:projectId/gce-instances/:name/ssh-access',
  ])
    assert.ok(!committed.passed.includes(route), route)
  assert.ok(committed.passed.every((route) => !route.includes('/admin/')))
})

void test('of an AI’s sign-in on a computer, only connecting it is on the list', () => {
  // What it connects outlives the web session: after a computer's first AI, the API takes a new
  // confirmation from the person (mexerica/web-ai-sign-in).
  const login = '/teams/:teamId/agent-runtimes/:runtimeId/login'

  assert.deepEqual(
    committed.passed
      .filter((route) => /\/agent(?:-runtime)?s\/:[^/]+\/(?:login|sign-in)/u.test(route))
      .toSorted(),
    [`DELETE ${login}`, `GET ${login}`, `POST ${login}`, `POST ${login}/code`].toSorted(),
  )
})

void test('routes asked through a helper, or with a method given from outside, are on the list', () => {
  for (const route of [
    'GET /auth/ai-consent',
    'PUT /auth/ai-consent',
    'GET /invitations',
    'GET /teams/:teamId/invitations',
    'GET /mexerica-search/messages',
    'GET /mexerica-plugins/v1/:teamId/catalog',
    'GET /mexerica-mcp-calls/calls',
    'POST /mexerica-bot-bridge/owner/:teamId',
    'GET /teams/:teamId/box-accounts',
    'POST /teams/:teamId/mexerica-skill-trial/skills/:name/:id/stop',
  ])
    assert.ok(committed.passed.includes(route), route)
})

void test('no header kept out of the API is sent to it', () => {
  const lists = JSON.parse(
    readFileSync(new URL('passed-headers.json', `file://${LIST as string}`), 'utf8'),
  ) as { sent: string[]; never: string[] }

  assert.ok(lists.never.every((name) => !lists.sent.includes(name)))
})

import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

process.env.E2E_ARTIFACTS = mkdtempSync(join(tmpdir(), 'nuphos-e2e-log-'))
const { backendFailures, DESKTOP_STREAM_LEFT } = await import('./backend-log.ts')

const log = (lines: object[]) =>
  writeFileSync(
    join(process.env.E2E_ARTIFACTS ?? '', 'backend.log'),
    lines.map((line) => JSON.stringify(line)).join('\n'),
  )

// #3684: a resume that lost the race with a finished stream, which Desktop starts afresh from.
test('a stream that is no longer resumable is not a backend failure', () => {
  log([
    {
      level: 'warn',
      event: 'agent.chat.resume.redis_not_resumable',
      error_status: 409,
      error_code: 'stream_not_resumable',
    },
    { level: 'info', event: 'http.request', status: 409, error_code: 'stream_not_resumable' },
    {
      level: 'warn',
      event: 'agent.chat.client_breadcrumb',
      status: 409,
      code: 'stream_not_resumable',
      client_phase: 'fresh_start_fallback',
    },
  ])
  assert.deepEqual(backendFailures(0), [])
})

test('any other refused request still is', () => {
  log([{ level: 'info', event: 'http.request', status: 409, error_code: 'conflict' }])
  assert.equal(backendFailures(0).length, 1)
})

test('an optional Drive probe excuses only the disabled-feature GET', () => {
  const probe = {
    level: 'info',
    event: 'http.request',
    method: 'GET',
    path: '/agent/teams/123456789012345678901234/drive/browser',
    status: 404,
    error_code: 'mexerica_storage_disabled',
  }
  const unexpected = [
    { ...probe, status: 503 },
    { ...probe, method: 'POST' },
    { ...probe, error_code: 'not_found' },
    { ...probe, level: 'error' },
    { ...probe, path: `${probe.path}/other` },
  ]

  log([probe, ...unexpected])
  assert.deepEqual(
    backendFailures(0),
    unexpected.map((line) => JSON.stringify(line)),
  )
})

test('the models of an AI removed meanwhile may be missing, but not those of another', () => {
  const device = '01234567-89ab-cdef-0123-456789abcdef'
  const added = '89abcdef-0123-4567-89ab-cdef01234567'
  const http = { level: 'info', event: 'http.request' }
  const read = (agent: string) => ({
    ...http,
    method: 'GET',
    path: `/teams/123456789012345678901234/agent-runtimes/local_123456789012345678901234_${device}_${agent}/model-config`,
    status: 404,
    error_code: 'runtime_not_found',
  })
  const removed = (agent: string) => ({
    ...http,
    method: 'DELETE',
    path: `/agent/devices/${device}/agents/${agent}`,
    status: 204,
  })
  const unexpected = [
    read('opencode'),
    { ...read('codex'), status: 503 },
    { ...read('codex'), method: 'POST' },
    { ...removed('opencode'), status: 404, error_code: 'not_found' },
  ]

  log([
    read('codex'),
    removed('codex'),
    read(`claude-code_${added}`),
    removed(added),
    ...unexpected,
  ])
  assert.deepEqual(
    backendFailures(0),
    unexpected.map((line) => JSON.stringify(line)),
  )
})

test('the models of a disconnected computer may be missing, but not once it is back', () => {
  const device = '01234567-89ab-cdef-0123-456789abcdef'
  const read = {
    level: 'info',
    event: 'http.request',
    method: 'GET',
    path: `/teams/t/agent-runtimes/local_123456789012345678901234_${device}_codex/model-config`,
    status: 404,
    error_code: 'runtime_not_found',
  }
  const tunnel = (state: string, id = device) => ({
    level: 'info',
    event: `agent.local_runtime.tunnel_${state}`,
    device_id: id,
  })

  log([tunnel('opened'), tunnel('closed'), read])
  assert.deepEqual(backendFailures(0), [])
  log([tunnel('closed'), tunnel('opened'), read])
  assert.equal(backendFailures(0).length, 1)
  log([tunnel('closed', 'another'), read])
  assert.equal(backendFailures(0).length, 1)
  log([read, tunnel('closed')])
  assert.equal(backendFailures(0).length, 1)
  // Closed by the scenario before, and the computer's own runtime, which names no agent.
  log([tunnel('closed'), { ...read, path: read.path.replace('_codex', '') }])
  assert.deepEqual(backendFailures(1), [])
})

test('AI consent may refuse optional offers but not writes or unrelated endpoints', () => {
  const http = {
    level: 'info',
    event: 'http.request',
    method: 'GET',
    status: 403,
    error_code: 'ai_consent_required',
  }
  const path = '/agent/mexerica-transcription/capabilities'
  const unexpected = [
    { ...http, path, method: 'POST' },
    { ...http, path, error_code: 'forbidden' },
    { ...http, path: '/agent/chat' },
  ]

  log([{ ...http, path }, { ...http, path: '/mexerica-outside-check/capabilities' }, ...unexpected])
  assert.deepEqual(
    backendFailures(0),
    unexpected.map((line) => JSON.stringify(line)),
  )
})

test('a Bot can lack a package, but a missing Bot or failed package write still fails', () => {
  const probe = {
    level: 'info',
    event: 'http.request',
    method: 'GET',
    path: '/agent/mexerica-bot-packages/bots/01234567-89ab-cdef-0123-456789abcdef',
    status: 404,
    error_code: 'package_not_found',
  }
  const unexpected = [
    { ...probe, error_code: 'not_found' },
    { ...probe, method: 'PUT', path: `${probe.path}/memories` },
  ]

  log([probe, ...unexpected])
  assert.deepEqual(
    backendFailures(0),
    unexpected.map((line) => JSON.stringify(line)),
  )
})

test('an unconfigured GitHub App can fail the Catalog readiness read only', () => {
  const probe = {
    level: 'info',
    event: 'http.request',
    method: 'GET',
    path: '/teams/123456789012345678901234/github-installations/install-url',
    status: 503,
    error_code: 'github_app_not_configured',
  }
  const warning = { ...probe, level: 'warn', event: 'http.request.error' }
  const unexpected = [
    { ...probe, method: 'POST' },
    { ...probe, path: '/github-app/install' },
    { ...probe, error_code: 'provider_unavailable' },
    { ...probe, status: 500 },
    { ...warning, level: 'error' },
    { ...warning, status: 502 },
  ]

  log([probe, warning, ...unexpected])
  assert.deepEqual(
    backendFailures(0),
    unexpected.map((line) => JSON.stringify(line)),
  )
})

test('Settings can probe admin access and optional connected apps without granting either', () => {
  const get = { level: 'info', event: 'http.request', method: 'GET' }
  const admin = { ...get, path: '/admin/session', status: 403, error_code: 'forbidden' }
  const apps = {
    ...get,
    path: '/mexerica/oauth/connections',
    status: 404,
    error_code: 'not_found',
  }
  const unexpected = [
    { ...admin, path: '/admin/usage' },
    { ...admin, status: 401 },
    { ...apps, path: `${apps.path}/other`, method: 'DELETE' },
    { ...apps, error_code: 'session_required', status: 403 },
  ]

  log([admin, apps, ...unexpected])
  assert.deepEqual(
    backendFailures(0),
    unexpected.map((line) => JSON.stringify(line)),
  )
})

// #5879: a 499 the client left is excused only where a scenario expects it (the computer card's
// desktop stream), so one on any other route, such as a hang the client gave up on, still counts.
test('a request the client left is still a backend failure', () => {
  log([
    {
      level: 'info',
      event: 'http.request',
      method: 'GET',
      path: '/teams/t/agents',
      status: 499,
      error_code: 'client_closed',
    },
  ])
  assert.equal(backendFailures(0).length, 1)
})

// #5879: the withdrawn computer card scenario excuses its desktop stream's 499 only when the
// backend says the client left; any other 499 on that route still counts.
test('a desktop stream the client left is excused only as client_closed', () => {
  const desktop = {
    level: 'info',
    event: 'http.request',
    method: 'GET',
    path: '/teams/t/runtime-desktop/d/0',
  }

  log([{ ...desktop, status: 499, error_code: 'client_closed' }])
  assert.deepEqual(backendFailures(0, DESKTOP_STREAM_LEFT), [])
  log([{ ...desktop, status: 499, error_code: 'request_timeout' }])
  assert.equal(backendFailures(0, DESKTOP_STREAM_LEFT).length, 1)
})

test('an approval may be gone once its own chat was stopped, but not before or in another', () => {
  const chat = '/agent/conversations/01234567-89ab-cdef-0123-456789abcdef'
  const other = '/agent/conversations/89abcdef-0123-4567-89ab-cdef01234567'
  const http = { level: 'info', event: 'http.request' }
  const read = (path: string) => ({
    ...http,
    method: 'GET',
    path: `${path}/tool-approvals/11111111-2222-3333-4444-555555555555`,
    status: 404,
    error_code: 'not_found',
  })
  const stop = { ...http, method: 'POST', path: `${chat}/cancel-runtime`, status: 200 }

  log([stop, read(chat)])
  assert.deepEqual(backendFailures(0), [])
  log([read(chat), stop])
  assert.equal(backendFailures(0).length, 1)
  log([stop, read(other)])
  assert.equal(backendFailures(0).length, 1)
  log([stop, { ...read(chat), method: 'POST' }])
  assert.equal(backendFailures(0).length, 1)
  const answer = { ...read(chat), method: 'POST', status: 200, error_code: undefined }

  log([answer, read(chat)])
  assert.deepEqual(backendFailures(0), [])
  log([answer, read(other)])
  assert.equal(backendFailures(0).length, 1)
})

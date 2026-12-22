import assert from 'node:assert/strict'
import { beforeEach, mock, test } from 'node:test'

mock.module('../analytics.ts', { namedExports: { captureMain: () => {} } })
mock.module('../client-version.ts', {
  namedExports: { CLIENT_VERSION_HEADER: 'x-test', CLIENT_VERSION_VALUE: 'test' },
})

const { authSession } = await import('../auth-session.ts')
const { callJson } = await import('../agent/http.ts')
const { call } = await import('../atlas/client.ts')
const { atlasErrorInfo } = await import('../atlas/error.ts')
const { onLegalConsentHold, releaseLegalConsent } = await import('./legal-consent-hold.ts')

const api = 'https://a.example.test'
let accepted = false
let asked: string[] = []
let changes: boolean[] = []

mock.method(globalThis, 'fetch', async (url: string) => {
  asked.push(url.slice(api.length))

  return accepted
    ? Response.json({ ok: true })
    : Response.json(
        { error: { code: 'legal_consent_required', message: 'Accept first' } },
        { status: 403 },
      )
})
onLegalConsentHold((held) => changes.push(held))

let account = 0

beforeEach(() => {
  account += 1
  authSession.use(api, `token-${String(account)}`, `user-${String(account)}`)
  accepted = false
  asked = []
  changes = []
})

const refused = (request: Promise<unknown>) =>
  assert.rejects(request, (error) => {
    assert.deepEqual(atlasErrorInfo(error), {
      message: 'Accept first',
      code: 'legal_consent_required',
    })

    return true
  })

test('after one refusal neither client asks the backend again until the account accepts', async () => {
  await refused(callJson('GET', '/agent/conversations?teamId=t'))
  for (let i = 0; i < 20; i++) {
    await refused(callJson('GET', '/agent/conversations?teamId=t'))
    await refused(call('GET', '/teams/t/members'))
  }
  assert.deepEqual(asked, ['/agent/conversations?teamId=t'])
  assert.deepEqual(changes, [true])

  accepted = true
  releaseLegalConsent({ api, token: `token-${String(account)}` })
  assert.deepEqual(await callJson('GET', '/agent/conversations'), { ok: true })
  assert.deepEqual(await call('GET', '/teams/t/members'), { ok: true })
  assert.deepEqual(changes, [true, false])
})

test('a refusal of the console client holds the agent client too', async () => {
  await refused(call('GET', '/teams/t/members'))
  await refused(callJson('POST', '/agent/chat', {}))
  assert.deepEqual(asked, ['/teams/t/members'])
})

test('what the backend answers without the acceptance still goes out', async () => {
  await refused(callJson('GET', '/agent/conversations'))
  accepted = true
  await call('GET', '/auth/plan')
  await callJson('POST', '/agent/chat/s/abort?x=1')
  assert.deepEqual(asked.slice(1), ['/auth/plan', '/agent/chat/s/abort?x=1'])
})

test('another account is not held by the refusal of the last one', async () => {
  await refused(callJson('GET', '/agent/conversations'))
  authSession.use(api, 'token-next', 'user-next')
  accepted = true
  assert.deepEqual(await callJson('GET', '/agent/conversations'), { ok: true })
  assert.deepEqual(changes, [true, false])
})

test('another refusal does not hold anything', async () => {
  mock.method(globalThis, 'fetch', async () =>
    Response.json({ error: { code: 'forbidden', message: 'No' } }, { status: 403 }),
  )
  await assert.rejects(callJson('GET', '/agent/conversations'))
  assert.deepEqual(changes, [])
})

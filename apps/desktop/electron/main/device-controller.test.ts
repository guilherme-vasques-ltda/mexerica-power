// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, mock, test } from 'node:test'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dev-registration-'))

process.env.NUPHOS_CLI_CONFIG = path.join(dir, 'cli.yaml')
process.env.NUPHOS_API_URL = 'http://127.0.0.1:3718'
delete process.env.ATLAS_API_URL
mock.module('./env.ts', { namedExports: { isDev: true } })
mock.module('../client-version.ts', {
  namedExports: { CLIENT_VERSION_HEADER: 'x-test', CLIENT_VERSION_VALUE: 'test' },
})
mock.module('./device-identity.ts', {
  namedExports: {
    readDeviceIdentity: () => ({ deviceId: 'dev-device', label: 'M5', createdAt: '' }),
    setDeviceLabel: () => {
      throw new Error('not used')
    },
  },
})
mock.module('../agent/local-exec.ts', {
  namedExports: { logLocalTool: () => {}, normalizeToolError: String },
})
mock.module('../auth/request-context.ts', {
  namedExports: {
    requestContext: async () => ({
      ...(await import('../auth-session.ts')).authSession.context(),
      token: 'test-token',
    }),
  },
})
mock.module('../fetch-error.ts', {
  namedExports: { tagRequest: () => 'test-request', backendFailure: (e: unknown) => e },
})

const { setApiUrl } = await import('../api-endpoint.ts')
const { authSession } = await import('../auth-session.ts')
const { holdForLegalConsent, releaseLegalConsent } =
  await import('../mexerica/legal-consent-hold.ts')
const { setTokenSource } = await import('../agent/http.ts')
const { syncDeviceRegistration } = await import('./device-controller.ts')
const requests: string[] = []

mock.method(globalThis, 'fetch', async (url: string | URL | Request) => {
  requests.push(String(url))

  return Response.json({ ok: true })
})
after(() => fs.rmSync(dir, { recursive: true, force: true }))

test('a dev Desktop registers locally, but never when its endpoint is Cloud', async () => {
  setApiUrl(null)
  await syncDeviceRegistration()
  assert.deepEqual(requests.splice(0), ['http://127.0.0.1:3718/agent/devices'])
  setApiUrl('https://api.mexerica.app')
  await syncDeviceRegistration()
  assert.deepEqual(requests, [])
})

test('switching to Cloud while machine metadata is pending cancels registration', async () => {
  setApiUrl(null)
  const registration = syncDeviceRegistration()

  setApiUrl('https://api.mexerica.app')
  await registration
  assert.deepEqual(requests, [])
})

test('an in-flight registration cannot be redirected to Cloud while reading the token', async () => {
  setApiUrl(null)
  let resolveToken!: (token: string) => void
  let tokenRead!: () => void
  const token = new Promise<string>((resolve) => {
    resolveToken = resolve
  })
  const readingToken = new Promise<void>((resolve) => {
    tokenRead = resolve
  })

  setTokenSource(() => {
    tokenRead()

    return token
  })
  const registration = syncDeviceRegistration()

  await readingToken
  setApiUrl('https://api.mexerica.app')
  resolveToken('test-token')
  await registration
  assert.deepEqual(requests, ['http://127.0.0.1:3718/agent/devices'])
})

test('accepting the terms registers the computer that was refused before them', async () => {
  const account = { api: 'http://127.0.0.1:3718', token: 'test-token' }

  setApiUrl(null)
  authSession.use(account.api, account.token, 'new-user')
  holdForLegalConsent(account, 'Accept first')
  requests.splice(0)
  releaseLegalConsent(account)
  for (let i = 0; i < 100 && requests.length === 0; i++)
    await new Promise((resolve) => setTimeout(resolve, 10))
  assert.deepEqual(requests.splice(0), ['http://127.0.0.1:3718/agent/devices'])
})

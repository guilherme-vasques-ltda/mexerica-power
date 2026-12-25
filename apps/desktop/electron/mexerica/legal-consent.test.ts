import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, beforeEach, mock, test } from 'node:test'

import {
  LEGAL_CONSENT_CHANGED,
  LEGAL_PRIVACY_VERSION,
  LEGAL_TERMS_VERSION,
} from '../../shared/mexerica/legal-consent.ts'

import type { LegalConsentUpdateInput } from '../../shared/mexerica/legal-consent.ts'
import type { AddressInfo } from 'node:net'

type Held = { channel: string; held: boolean }

const accepted = new Set<string>()
const broadcasts: Held[] = []
let asked: string[] = []
let failSave = false

const doc = (on: boolean, requiredVersion: string) => ({
  requiredVersion,
  version: on ? requiredVersion : null,
  accepted: on,
  acceptedAt: null,
  updatedAt: null,
})
const statusOf = (terms: boolean, privacy: boolean) => ({
  version: LEGAL_TERMS_VERSION,
  terms: doc(terms, LEGAL_TERMS_VERSION),
  privacy: doc(privacy, LEGAL_PRIVACY_VERSION),
  allAccepted: terms && privacy,
})

// Answers as the backend does: enforceLegalConsent refuses all but /auth/ until the acceptance.
const server = createServer((req, res) => {
  const token = req.headers.authorization?.replace('Bearer ', '') ?? ''
  const reply = (code: number, body: unknown) => {
    res.writeHead(code, { 'content-type': 'application/json' })
    res.end(JSON.stringify(body))
  }
  let text = ''

  asked.push(`${req.method ?? ''} ${req.url ?? ''}`)
  req.on('data', (chunk: Buffer) => {
    text += chunk.toString()
  })
  req.on('end', () => {
    if (req.url === '/auth/legal-consent') {
      if (req.method !== 'PUT') {
        reply(200, statusOf(accepted.has(token), accepted.has(token)))

        return
      }
      if (failSave) {
        reply(500, { error: { code: 'internal', message: 'Not saved' } })

        return
      }
      const input = JSON.parse(text) as LegalConsentUpdateInput
      const status = statusOf(input.terms?.accepted === true, input.privacy?.accepted === true)

      if (status.allAccepted) accepted.add(token)
      reply(200, status)
    } else if (accepted.has(token)) {
      reply(200, [{ id: 'team' }])
    } else {
      reply(403, { error: { code: 'legal_consent_required', message: 'Accept first' } })
    }
  })
})

await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
const port = String((server.address() as AddressInfo).port)
const home = mkdtempSync(path.join(tmpdir(), 'mexerica-legal-consent-'))

process.env.NUPHOS_CLI_CONFIG = path.join(home, 'cli.yaml')
// As a self-hosted server on this computer is usually typed; the saved sign-in says 127.0.0.1.
process.env.MEXERICA_API_URL = `http://localhost:${port}`

mock.module('../agent/notify.ts', {
  namedExports: {
    broadcast: (channel: string, held: boolean) => broadcasts.push({ channel, held }),
  },
})
mock.module('../analytics.ts', { namedExports: { captureMain: () => null } })
mock.module('../client-version.ts', {
  namedExports: { CLIENT_VERSION_HEADER: 'x-test', CLIENT_VERSION_VALUE: 'test' },
})

const { apiUrl } = await import('../api-endpoint.ts')
const { call } = await import('../atlas/client.ts')
const { atlasErrorInfo } = await import('../atlas/error.ts')
const { readConfig, writeConfig } = await import('../auth/config.ts')
const { legalConsentRefusal, releaseLegalConsent } = await import('./legal-consent-hold.ts')
const { readLegalConsent, saveLegalConsent } = await import('./legal-consent.ts')

const both: LegalConsentUpdateInput = {
  terms: { version: LEGAL_TERMS_VERSION, accepted: true },
  privacy: { version: LEGAL_PRIVACY_VERSION, accepted: true },
}
const teams = () => call<{ id: string }[]>('GET', '/teams')
const refused = (request: Promise<unknown>) =>
  assert.rejects(request, (error) => {
    assert.equal(atlasErrorInfo(error).code, 'legal_consent_required')

    return true
  })

let account = 0

async function signIn(): Promise<void> {
  account += 1
  const token = `token-${String(account)}`
  const name = `user-${String(account)}`

  await writeConfig({
    token,
    api: apiUrl(),
    userInfo: { id: name, name, email: `${name}@example.test`, username: name },
  })
  asked = []
  broadcasts.length = 0
}

beforeEach(async () => {
  failSave = false
  await signIn()
})

after(async () => {
  await writeConfig({})
  server.closeAllConnections()
  server.close()
  rmSync(home, { recursive: true, force: true })
})

test('a new account reads its teams right after accepting, without a restart', async () => {
  assert.notEqual((await readConfig()).api, apiUrl())
  await refused(teams())
  await refused(teams())
  assert.deepEqual(asked, ['GET /teams'])

  assert.equal((await saveLegalConsent(both)).allAccepted, true)
  assert.deepEqual(await teams(), [{ id: 'team' }])
  assert.deepEqual(broadcasts, [
    { channel: LEGAL_CONSENT_CHANGED, held: true },
    { channel: LEGAL_CONSENT_CHANGED, held: false },
  ])
})

test('accepting on another device lets the requests out at the next check', async () => {
  await refused(teams())
  accepted.add(`token-${String(account)}`)
  assert.equal((await readLegalConsent()).supported, true)
  assert.deepEqual(await teams(), [{ id: 'team' }])
})

test('accepting one document or failing to save keeps the requests held', async () => {
  await refused(teams())
  assert.equal((await saveLegalConsent({ terms: both.terms })).allAccepted, false)
  await refused(teams())

  failSave = true
  await assert.rejects(saveLegalConsent(both), /Not saved/)
  await refused(teams())
  await readLegalConsent()
  await refused(teams())
  assert.deepEqual(
    asked.filter((request) => request === 'GET /teams'),
    ['GET /teams'],
  )
})

test('an account that already accepted is never held', async () => {
  accepted.add(`token-${String(account)}`)
  await readLegalConsent()
  assert.deepEqual(await teams(), [{ id: 'team' }])
  assert.deepEqual(broadcasts, [])
})

test('only the same account on the same backend is released', async () => {
  const token = `token-${String(account)}`
  const held = { api: apiUrl(), token }

  await refused(teams())
  releaseLegalConsent({ api: held.api, token: 'token-other' })
  releaseLegalConsent({ api: 'http://localhost:1', token })
  releaseLegalConsent({ api: 'https://api.mexerica.app', token })
  assert.equal(legalConsentRefusal(held, '/teams'), 'Accept first')
  releaseLegalConsent({ api: `http://127.0.0.1:${port}`, token })
  assert.equal(legalConsentRefusal(held, '/teams'), null)
})

import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import {
  GOOGLE_TERMS,
  googleFilesDeclared,
} from '../../../../runtime/image/mexerica/google-files.mjs'
import {
  renameConnection,
  saveConnection,
} from '../../../../runtime/image/mexerica/pi-connections.mjs'
import { GOOGLE_ACCESS_TERMS_VERSION } from '../../../shared/mexerica/google-access.ts'

import { piGoogleAccess } from './pi-google-access.ts'

import type { TestContext } from 'node:test'

const google = {
  baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
  protocol: 'openai-chat',
  models: ['gemini-3.1-pro-preview'],
} as const

function setup(t: TestContext) {
  const dir = mkdtempSync(path.join(tmpdir(), 'pi-google-'))

  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const id = saveConnection(dir, { ...google, name: 'Work', key: 'key-one-00' })
  const as = (teamId: string) => ({ owner: 'o', server: 's', teamId, guard: () => {} })
  const read = (team: string) => piGoogleAccess(dir, id, team).read(as(team), id)
  const declare = async (team: string, change = {}) =>
    piGoogleAccess(dir, id, team).declare(as(team), id, {
      revision: (await read(team)).revision,
      termsVersion: GOOGLE_ACCESS_TERMS_VERSION,
      projectId: 'my-project',
      countryCode: 'BR',
      professional: true,
      adult: true,
      regionEligible: true,
      billingActive: true,
      ...change,
    })

  return { dir, id, as, read, declare }
}

test('a declaration is kept beside its connection and counts for its team alone', async (t) => {
  const { dir, id, as, read, declare } = setup(t)

  assert.equal(GOOGLE_TERMS, GOOGLE_ACCESS_TERMS_VERSION)
  assert.equal((await read('one')).status, 'missing')
  assert.equal(googleFilesDeclared(dir, id, 'one'), false)
  assert.equal((await declare('one')).privateAllowed, true)
  assert.equal(googleFilesDeclared(dir, id, 'one'), true)
  assert.equal(googleFilesDeclared(dir, id, 'two'), false)
  assert.equal(googleFilesDeclared(dir, id, undefined), false)
  renameConnection(dir, id, 'Office')
  assert.equal(googleFilesDeclared(dir, id, 'one'), true)
  assert.doesNotMatch(readFileSync(path.join(dir, 'models.json'), 'utf8'), /key-one-00/u)

  const revoked = await piGoogleAccess(dir, id, 'one').revoke(as('one'), id, {
    revision: (await read('one')).revision,
  })

  assert.equal(revoked.status, 'revoked')
  assert.equal(googleFilesDeclared(dir, id, 'one'), false)
})

test('the rule is the embedded engine’s: billing, one project a key, and a new key asks again', async (t) => {
  const { dir, id, read, declare } = setup(t)

  assert.equal((await declare('one', { billingActive: false })).privateAllowed, false)
  assert.equal(googleFilesDeclared(dir, id, 'one'), false)
  await assert.rejects(declare('one', { countryCode: 'ZZ' }))
  await assert.rejects(declare('two', { projectId: 'other-project' }))
  await declare('one')
  assert.equal(googleFilesDeclared(dir, id, 'one'), true)
  saveConnection(dir, { id, models: [...google.models], key: 'key-new-00' })
  assert.equal(googleFilesDeclared(dir, id, 'one'), false)
  assert.equal((await read('one')).status, 'missing')
})

test('a connection to another service has nothing to declare', async (t) => {
  const { dir, as } = setup(t)
  const id = saveConnection(dir, {
    name: 'Other',
    protocol: 'openai-chat',
    baseUrl: 'https://api.example.com/v1',
    models: ['m'],
    key: 'key-two-00',
  })

  assert.equal((await piGoogleAccess(dir, id, 'one').read(as('one'), id)).status, 'unavailable')
})

import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { ANTIGRAVITY_GOOGLE_CLOUD_UNAVAILABLE } from '../../../src/mexerica/availability.ts'
import { parseCustomProvider, readCustomProviders } from '../local-runtime/custom-provider.ts'

import { googleCloudSwitch } from './antigravity-google-cloud.ts'

const project = { type: 'google-cloud', project: 'acme-prod', location: 'global' }

test('the main process refuses Antigravity on Google Cloud while it is off', () => {
  assert.equal(googleCloudSwitch.enabled, false)
  assert.throws(() => parseCustomProvider(project, 'antigravity'), {
    message: ANTIGRAVITY_GOOGLE_CLOUD_UNAVAILABLE,
  })
})

test('a Google Cloud project saved before is not applied while it is off', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'agy-gcp-'))

  try {
    writeFileSync(path.join(dir, 'custom-providers.json'), JSON.stringify({ antigravity: project }))
    assert.equal(readCustomProviders(dir).antigravity, undefined)
    // The same file is applied once the option is on: the refusal is what kept it out.
    googleCloudSwitch.enabled = true
    assert.equal(readCustomProviders(dir).antigravity?.type, 'google-cloud')
  } finally {
    googleCloudSwitch.enabled = false
    rmSync(dir, { recursive: true, force: true })
  }
})

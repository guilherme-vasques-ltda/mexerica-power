// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { blockedSecretPaths } from './secrets.ts'

test('blocks secret-looking files and keeps their relative paths', () => {
  const input = [
    'src/app.ts',
    '.env',
    'config/.env.production',
    '.env.example',
    '.env.sample',
    '.env.template',
    'certs/server.pem',
    'tls.key',
    'cert.p12',
    'cert.pfx',
    'deploy/id_rsa',
    'deploy/id_rsa.pub',
    'keys/id_ed25519',
    'keys/id_ed25519.pub',
    '.npmrc',
    'sub/.pypirc',
    'sub/.netrc',
    'credentials.json',
    'notes/credentials.json',
    'sub/.env.example.local',
    '.ENV',
  ]

  assert.deepEqual(blockedSecretPaths(input), [
    '.env',
    'config/.env.production',
    'certs/server.pem',
    'tls.key',
    'cert.p12',
    'cert.pfx',
    'deploy/id_rsa',
    'deploy/id_rsa.pub',
    'keys/id_ed25519',
    'keys/id_ed25519.pub',
    '.npmrc',
    'sub/.pypirc',
    'sub/.netrc',
    'credentials.json',
    'notes/credentials.json',
    'sub/.env.example.local',
    '.ENV',
  ])
})

test('accepts ordinary files and the sample env files', () => {
  assert.deepEqual(
    blockedSecretPaths([
      'src/index.ts',
      'README.md',
      'keys/readme.txt',
      '.env.example',
      'config/.env.sample',
      '.env.template',
      '.env example',
    ]),
    [],
  )
})

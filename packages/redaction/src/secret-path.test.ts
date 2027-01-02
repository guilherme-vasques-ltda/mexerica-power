import assert from 'node:assert/strict'
import { test } from 'node:test'

import { isSecretPath } from './secret-path.ts'

test('rejects credential files and directories, including examples and renamed key files', () => {
  for (const path of [
    '.env',
    'app/.env.example',
    'app/.ENV.production',
    '.envrc',
    '.npmrc',
    '.pypirc',
    '.netrc',
    '.git-credentials',
    'app/Credentials.json',
    'keys/host.pem',
    'host.KEY',
    'host.p12',
    'host.pfx',
    'host.jks',
    'host.keystore',
    'host.kdbx',
    'id_rsa.pub',
    'id_ed25519.old',
    '.ssh/config',
    'home\\.aws\\config',
    'sample/.gnupg/trustdb',
    '.aws',
    'key.pem. ',
  ]) {
    assert.equal(isSecretPath(path), true, path)
  }

  for (const path of [
    'src/env.ts',
    'ssh/config',
    'docs/credentials.json.md',
    'ops/aws.yml',
    'key.ts',
  ]) {
    assert.equal(isSecretPath(path), false, path)
  }
})

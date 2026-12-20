// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { GithubGitError } from './errors.ts'
import { assertPublishConfig } from './safe-config.ts'

test('refuses unsafe local Git settings and keeps ordinary ones', () => {
  const unsafe = [
    'hook.pre-commit.command',
    'Hook.prepare-commit-msg',
    'core.askPass',
    'core.askpass',
    'credential.helper',
    'credential.https://github.com.helper',
    'http.proxy',
    'http.https://github.com/o/r.git.sslVerify',
    'url.x.insteadOf',
    'remote.origin.proxy',
    'remote.origin.pushurl',
    'remote.origin.receivepack',
    'remote.origin.uploadpack',
    'core.gitproxy',
    'core.sshCommand',
    'include.path',
    'includeIf.gitdir:~/x.path',
  ]

  for (const key of unsafe) {
    assert.throws(
      () => assertPublishConfig(new Map([[key, 'value']])),
      (error: unknown) => error instanceof GithubGitError && error.kind === 'unsafe-config',
      key,
    )
  }
  assert.doesNotThrow(() =>
    assertPublishConfig(
      new Map([
        ['user.name', 'Test'],
        ['core.autocrlf', 'false'],
        ['remote.origin.url', 'https://github.com/acme/app.git'],
      ]),
    ),
  )
})

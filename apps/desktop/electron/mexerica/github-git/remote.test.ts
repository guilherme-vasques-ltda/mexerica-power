// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { githubHttpsUrl, parseGithubRemote } from './remote.ts'

test('parses GitHub HTTPS, SCP and SSH remotes', () => {
  for (const url of [
    'https://github.com/acme/app',
    'https://github.com/acme/app.git',
    'git@github.com:acme/app',
    'git@github.com:acme/app.git',
    'ssh://git@github.com/acme/app',
    'ssh://git@github.com/acme/app.git',
    'https://github.com/Acme-2/my.repo_name-1',
  ]) {
    const parsed = parseGithubRemote(url)

    assert.ok(parsed, url)
    assert.match(parsed.owner, /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/)
    assert.match(parsed.repo, /^[A-Za-z0-9._-]{1,100}$/)
  }
  assert.deepEqual(parseGithubRemote('https://github.com/acme/app.git'), {
    owner: 'acme',
    repo: 'app',
  })
  assert.deepEqual(parseGithubRemote('git@github.com:acme/app'), { owner: 'acme', repo: 'app' })
  assert.deepEqual(parseGithubRemote('ssh://git@github.com/acme/app.git'), {
    owner: 'acme',
    repo: 'app',
  })
  assert.equal(githubHttpsUrl('acme', 'app'), 'https://github.com/acme/app.git')
})

test('rejects unsafe, non-GitHub and malformed remotes', () => {
  for (const url of [
    '--upload-pack=x',
    'https://github.com/acme/app?--upload-pack=x',
    'https://github.com/acme/app --upload-pack=x',
    'https://github.com/acme/--upload-pack=x',
    'git@github.com:acme/app --upload-pack=x',
    'file:///tmp/repo.git',
    'ext::sh -c touch% /tmp/x',
    'https://gitlab.com/acme/app',
    'https://user@github.com/acme/app',
    'https://github.com/-acme/app',
    'https://github.com/ac_me/app',
    'https://github.com/acme/..',
    'https://github.com/acme/.',
    'https://github.com/acme/.git',
    'https://github.com/acme/bad repo',
    'https://github.com/acme/app/extra',
    'https://github.com/acme/app/',
    `https://github.com/${'a'.repeat(40)}/app`,
    `https://github.com/acme/${'a'.repeat(101)}`,
  ]) {
    assert.equal(parseGithubRemote(url), null, url)
  }
})

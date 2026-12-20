import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseRepoLink } from './repo-link.ts'

test('normalizes GitHub links and owner/repo into owner/repo', () => {
  for (const link of [
    'https://github.com/acme/app',
    'https://github.com/acme/app.git',
    'git@github.com:acme/app',
    'git@github.com:acme/app.git',
    'github.com/acme/app',
    'github.com/acme/app.git',
    'acme/app',
    'acme/app.git',
    'acme/my.repo-name_2',
  ])
    assert.match(parseRepoLink(link) ?? '', /^acme\//)
  assert.equal(parseRepoLink('https://github.com/acme/app.git'), 'acme/app')
  assert.equal(parseRepoLink('git@github.com:acme/app.git'), 'acme/app')
  assert.equal(parseRepoLink('github.com/acme/app'), 'acme/app')
  assert.equal(parseRepoLink('acme/app'), 'acme/app')
})

test('refuses git options, other protocols and hosts, traversal and spaces', () => {
  for (const bad of [
    '--upload-pack=acme/app',
    'https://github.com/--upload-pack=/app',
    'file:///etc/passwd',
    'file://github.com/acme/app',
    'ext::sh -c id',
    'https://gitlab.com/acme/app',
    'git@gitlab.com:acme/app',
    'https://github.com.evil.example/acme/app',
    'http://github.com/acme/app',
    'ssh://git@github.com/acme/app',
    'https://github.com/acme/app/tree/main',
    'acme/..',
    'acme/../evil',
    '../acme/app',
    '/acme/app',
    'acme /app',
    ' acme/app',
    'acme/app\n',
    '',
  ])
    assert.equal(parseRepoLink(bad), null, bad)
})

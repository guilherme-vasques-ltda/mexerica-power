import { beforeEach, describe, expect, test } from 'bun:test'

import {
  clearApprovedCommandPrefixes,
  grantCommandPrefix,
  hasApprovedCommandPrefix,
  parseSimpleCommandTokens,
  validatePrefixRule,
} from './command-prefix'

beforeEach(() => {
  clearApprovedCommandPrefixes()
})

describe('parseSimpleCommandTokens', () => {
  test('splits simple commands including quoted arguments', () => {
    expect(parseSimpleCommandTokens('git commit -m "fix bug"')).toEqual([
      'git',
      'commit',
      '-m',
      'fix bug',
    ])
  })

  test('rejects chaining, pipes, redirection, subshells and newlines', () => {
    expect(parseSimpleCommandTokens('git pull && rm -rf /')).toBeNull()
    expect(parseSimpleCommandTokens('git status | cat')).toBeNull()
    expect(parseSimpleCommandTokens('git status; id')).toBeNull()
    expect(parseSimpleCommandTokens('git log > /tmp/out')).toBeNull()
    expect(parseSimpleCommandTokens('git commit -m "$(id)"')).toBeNull()
    expect(parseSimpleCommandTokens('git pull\nrm -rf /')).toBeNull()
  })
})

describe('validatePrefixRule', () => {
  test('accepts narrow matching command prefixes', () => {
    expect(validatePrefixRule('git pull origin main', ['git', 'pull'])).toEqual(['git', 'pull'])
    expect(validatePrefixRule('bun test src/foo.test.ts', ['bun', 'test'])).toEqual(['bun', 'test'])
  })

  test('rejects shells, sudo, bare interpreters, and mismatched prefixes', () => {
    expect(validatePrefixRule('bash -c "rm -rf /"', ['bash'])).toBeNull()
    expect(validatePrefixRule('sudo git pull', ['sudo', 'git'])).toBeNull()
    expect(validatePrefixRule('rm -rf /tmp/x', ['rm'])).toBeNull()
    expect(validatePrefixRule('git push --force', ['git'])).toBeNull()
    expect(validatePrefixRule('git push --force', ['git', 'pull'])).toBeNull()
    expect(validatePrefixRule('git pull && rm -rf /', ['git', 'pull'])).toBeNull()
  })
})

describe('session-scoped command prefix grants', () => {
  const scope = { sessionId: 's1', userId: 'u1', deviceId: 'mac' }

  test('matches subsequent commands under the same session, actor, and device only', () => {
    grantCommandPrefix(scope, ['git', 'pull'], 1000)

    expect(hasApprovedCommandPrefix(scope, 'git pull origin main', 2000)).toBe(true)
    expect(hasApprovedCommandPrefix(scope, 'git push origin main', 2000)).toBe(false)
    expect(hasApprovedCommandPrefix(scope, 'git pull && id', 2000)).toBe(false)
    expect(hasApprovedCommandPrefix({ ...scope, userId: 'u2' }, 'git pull origin main', 2000)).toBe(
      false,
    )
    expect(
      hasApprovedCommandPrefix({ ...scope, sessionId: 's2' }, 'git pull origin main', 2000),
    ).toBe(false)
    expect(
      hasApprovedCommandPrefix({ ...scope, deviceId: 'other' }, 'git pull origin main', 2000),
    ).toBe(false)
  })
})

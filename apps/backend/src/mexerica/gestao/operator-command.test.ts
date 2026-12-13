import { describe, expect, test } from 'bun:test'

import { parseGestaoCommand } from './operator-command'

describe('parseGestaoCommand', () => {
  test('reads grant, revoke and list, by address or account id', () => {
    expect(
      parseGestaoCommand(['grant', '--email', 'a@example.test', '--role', 'owner', '--days', '90']),
    ).toEqual({ kind: 'grant', who: { email: 'a@example.test' }, role: 'owner', days: 90 })
    expect(parseGestaoCommand(['revoke', '--user', 'abc'])).toEqual({
      kind: 'revoke',
      who: { user: 'abc' },
    })
    expect(parseGestaoCommand(['list'])).toEqual({ kind: 'list' })
  })

  test('refuses an unknown role, a grant without an end, no account, or two at once', () => {
    for (const argv of [
      ['grant', '--email', 'a@example.test', '--role', 'admin', '--days', '90'],
      ['grant', '--email', 'a@example.test', '--role', 'owner'],
      ['grant', '--email', 'a@example.test', '--role', 'owner', '--days', '0'],
      ['grant', '--email', 'a@example.test', '--role', 'owner', '--days', '366'],
      ['grant', '--email', 'a@example.test', '--role', 'owner', '--days', '1.5'],
      ['grant', '--role', 'owner', '--days', '30'],
      ['grant', '--email', '--role', 'owner', '--days', '30'],
      ['revoke', '--email', 'a@example.test', '--user', 'abc'],
      ['revoke'],
      ['promote'],
      [],
    ]) {
      expect(() => parseGestaoCommand(argv)).toThrow()
    }
  })
})

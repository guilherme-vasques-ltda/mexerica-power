import { describe, expect, test } from 'bun:test'

import { parseGestaoCommand } from './operator-command'

describe('parseGestaoCommand', () => {
  test('reads grant, revoke and list', () => {
    expect(
      parseGestaoCommand(['grant', '--subject', 's-1', '--role', 'owner', '--days', '90']),
    ).toEqual({ kind: 'grant', subject: 's-1', role: 'owner', days: 90 })
    expect(parseGestaoCommand(['revoke', '--subject', 's-1'])).toEqual({
      kind: 'revoke',
      subject: 's-1',
    })
    expect(parseGestaoCommand(['list'])).toEqual({ kind: 'list' })
  })

  test('refuses an unknown role, a grant without an end and a missing subject', () => {
    for (const argv of [
      ['grant', '--subject', 's-1', '--role', 'admin', '--days', '90'],
      ['grant', '--subject', 's-1', '--role', 'owner'],
      ['grant', '--subject', 's-1', '--role', 'owner', '--days', '0'],
      ['grant', '--subject', 's-1', '--role', 'owner', '--days', '366'],
      ['grant', '--subject', 's-1', '--role', 'owner', '--days', '1.5'],
      ['grant', '--role', 'owner', '--days', '30'],
      ['revoke'],
      ['revoke', '--subject', ''],
      ['promote'],
      [],
    ]) {
      expect(() => parseGestaoCommand(argv)).toThrow()
    }
  })
})

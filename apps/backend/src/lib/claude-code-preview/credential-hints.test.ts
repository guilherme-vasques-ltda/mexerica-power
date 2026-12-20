import { afterEach, describe, expect, test } from 'bun:test'

import { personalCredentialDetails } from './credential-hints'

const savedLinearFlag = process.env.MEXERICA_LINEAR

afterEach(() => {
  if (savedLinearFlag === undefined) delete process.env.MEXERICA_LINEAR
  else process.env.MEXERICA_LINEAR = savedLinearFlag
})

describe('personalCredentialDetails', () => {
  test.each(['github', 'linear', 'gmail'] as const)(
    'the %s hint names the connectionId to pass',
    (provider) => {
      const { hint } = personalCredentialDetails({ id: 'conn-1', provider, login: 'me' })

      expect(hint).toContain('connectionId is conn-1')
    },
  )

  test('the linear hint points to native tools while native Linear is on and to the old proxy when off', () => {
    delete process.env.MEXERICA_LINEAR
    const nativeHint = personalCredentialDetails({
      id: 'conn-1',
      provider: 'linear',
      login: 'me',
    }).hint

    expect(nativeHint).toContain('native Linear tools')
    expect(nativeHint).not.toContain('linear_accounts')
    process.env.MEXERICA_LINEAR = 'off'
    expect(
      personalCredentialDetails({ id: 'conn-1', provider: 'linear', login: 'me' }).hint,
    ).toContain('POST /teams/$TEAM/personal-credentials/linear/graphql')
  })
})

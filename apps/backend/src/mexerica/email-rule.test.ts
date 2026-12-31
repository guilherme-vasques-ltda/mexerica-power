import { describe, expect, test } from 'bun:test'

import { hasPublicEmailDomain, isPublicEmailDomain } from '@/lib/email-domains'
import { signInWithVerifiedEmail } from '@/lib/identity/auth'
import { getDiscoverableTeamsForEmail, joinTeamByEmailDomain } from '@/lib/identity/discovery'
import { signInWithPassword } from '@/lib/identity/password'
import { signInSocial } from '@/lib/identity/social'
import {
  assertEmailNotDisposable,
  isMexericaDisposableEmail,
  isMexericaDisposableEmailDomain,
} from '@/mexerica/disposable-email'

const USER_ID = '507f1f77bcf86cd799439011'
const TEAM_ID = '507f1f77bcf86cd799439012'
const DISPOSABLE = 'ana@mailinator.com'
const REFUSED = { code: 'disposable_email_not_allowed', status: 400 }

describe('disposable email domains', () => {
  test.each(['mailinator.com', 'yopmail.com', 'guerrillamail.com', 'tempmail.com', 'tememail.com'])(
    'recognizes %s',
    (domain) => expect(isMexericaDisposableEmailDomain(domain)).toBe(true),
  )

  test('recognizes a subdomain, any letter case, and a trailing dot', () => {
    expect(isMexericaDisposableEmailDomain('mx.mailinator.com')).toBe(true)
    expect(isMexericaDisposableEmail('Ana@MAILINATOR.com')).toBe(true)
    expect(isMexericaDisposableEmail('ana@mailinator.com.')).toBe(true)
  })

  test('does not take personal providers or company domains for temporary ones', () => {
    for (const email of [
      'ana@gmail.com',
      'ana@outlook.com',
      'ana@hotmail.com',
      'ana@live.com',
      'ana@msn.com',
      'ana@empresa.com.br',
      'ana@minhamailinator.com.br',
    ])
      expect(isMexericaDisposableEmail(email)).toBe(false)
    expect(isMexericaDisposableEmail('sem-arroba')).toBe(false)
  })

  test('recognizes an internationalized domain written in Unicode', () => {
    expect(isMexericaDisposableEmail('ana@yahóo.com')).toBe(true)
    expect(isMexericaDisposableEmail('ana@xn--yaho-sqa.com')).toBe(true)
  })

  test('the refusal carries a stable code the apps translate', () => {
    expect(() => assertEmailNotDisposable(DISPOSABLE)).toThrow(expect.objectContaining(REFUSED))
    expect(() => assertEmailNotDisposable('ana@gmail.com')).not.toThrow()
  })
})

describe('temporary email on every way in', () => {
  test('email sign-up and sign-in are refused before anything is stored', async () => {
    await expect(signInWithVerifiedEmail(DISPOSABLE)).rejects.toMatchObject(REFUSED)
  })

  test('a session is never issued for a temporary address, even an old account', async () => {
    const { issueSession } = await import('@/lib/identity/start-session')

    await expect(issueSession({} as never, { user: { email: DISPOSABLE } } as never)).rejects.toMatchObject(
      REFUSED,
    )
  })

  test('password sign-in is refused', async () => {
    await expect(
      signInWithPassword({ email: DISPOSABLE, password: 'x'.repeat(16) }),
    ).rejects.toMatchObject(REFUSED)
  })

  test.each(['google', 'apple', 'oidc'] as const)(
    '%s sign-in is refused, new account or existing',
    async (provider) => {
      await expect(
        signInSocial(provider, { sub: 'x', email: DISPOSABLE, email_verified: true }),
      ).rejects.toMatchObject(REFUSED)
    },
  )
})

describe('personal providers only matter for the team’s recognized domain', () => {
  test('a Gmail or Outlook domain is personal, a company domain is not', () => {
    for (const domain of ['gmail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com'])
      expect(isPublicEmailDomain(domain)).toBe(true)
    expect(hasPublicEmailDomain('ana@empresa.com.br')).toBe(false)
  })

  test('a person with a personal email is never offered a team by domain', async () => {
    expect(await getDiscoverableTeamsForEmail(USER_ID, 'ana@gmail.com')).toEqual([])
    expect(await getDiscoverableTeamsForEmail(USER_ID, 'ana@outlook.com')).toEqual([])
    expect(await getDiscoverableTeamsForEmail(USER_ID, DISPOSABLE)).toEqual([])
  })

  test('joining a team by domain is refused for a personal or temporary email', async () => {
    for (const email of ['ana@gmail.com', 'ana@hotmail.com.br', DISPOSABLE])
      expect(await joinTeamByEmailDomain(TEAM_ID, USER_ID, email)).toEqual({ kind: 'not_allowed' })
  })
})

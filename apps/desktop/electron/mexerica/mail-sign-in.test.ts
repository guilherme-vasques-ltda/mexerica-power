// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { beforeEach, mock, test } from 'node:test'

import { appLink } from '../../../backend/src/mexerica/app-link.ts'

class AtlasHttpError extends Error {
  readonly status: number
  readonly code?: string

  constructor(message: string, status: number, code?: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

const GOOGLE = 'https://accounts.google.com/o/oauth2/v2/auth?state=s'
let calls: { path: string; body: Record<string, unknown> }[]
let session: AbortController
let reply: (path: string) => unknown

mock.module('../agent/http.ts', {
  namedExports: {
    AtlasHttpError,
    agentAccount: async () => ({
      userId: 'ana',
      api: 'https://api.example.invalid',
      token: 't',
      signal: session.signal,
    }),
    callJson: async (_method: string, path: string, body: Record<string, unknown>) => {
      calls.push({ path, body })

      return reply(path)
    },
  },
})
const { completeMailSignIn, isMailSignInUrl, startMailSignIn } = await import('./mail-sign-in.ts')

const input = { provider: 'gmail', access: ['read'], displayName: '' } as const
const start = (userId = 'ana') =>
  startMailSignIn(userId, 'team', { ...input, access: [...input.access] })
const back = (query: string) => `${appLink('mail-sign-in-callback')}?${query}`

beforeEach(() => {
  calls = []
  session = new AbortController()
  reply = (path) =>
    path.endsWith('/complete') ? { account: { id: 'g' } } : { authorizeUrl: GOOGLE }
})

test('only the instance that started finishes it, once', async () => {
  assert.equal(await start(), GOOGLE)
  assert.equal(isMailSignInUrl(back('state=s&code=c')), true)
  assert.deepEqual(await completeMailSignIn(back('state=s&code=c')), {
    userId: 'ana',
    teamId: 'team',
    account: { id: 'g' },
  })
  const { initiator } = calls[0].body

  assert.match(String(initiator), /^[\w-]{32,128}$/u)
  assert.deepEqual(calls[1], {
    path: '/mexerica-mail/v1/team/sign-in/complete',
    body: { state: 's', code: 'c', initiator },
  })
  assert.deepEqual(await completeMailSignIn(back('state=s&code=c')), {
    error: 'mail_sign_in_expired',
  })
  assert.equal(calls.length, 2)
})

test('a page of another account, or a link that is not Google, starts nothing', async () => {
  await assert.rejects(start('someone-else'), /account changed/u)
  assert.equal(calls.length, 0)
  reply = () => ({ authorizeUrl: 'https://accounts.google.com.evil.example/auth' })
  await assert.rejects(start())
  assert.deepEqual(await completeMailSignIn(back('state=s&code=c')), {
    error: 'mail_sign_in_expired',
  })
})

test('Outlook opens only the page of Microsoft', async () => {
  const outlook = () =>
    startMailSignIn('ana', 'team', { ...input, provider: 'outlook', access: [] })
  const page = 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize?state=s'

  reply = () => ({ authorizeUrl: page })
  assert.equal(await outlook(), page)
  await assert.rejects(start())
  for (const other of [
    GOOGLE,
    'http://login.microsoftonline.com/x',
    'https://login.microsoftonline.com.evil.example/x',
    'https://u:p@login.microsoftonline.com/x',
  ]) {
    reply = () => ({ authorizeUrl: other })
    await assert.rejects(outlook())
  }
})

test('a refusal keeps only its code, and signing out drops the sign-in', async () => {
  await start()
  assert.deepEqual(await completeMailSignIn(back('error=access_denied')), {
    userId: 'ana',
    teamId: 'team',
    error: 'access_denied',
  })
  await start()
  reply = () => {
    throw new AtlasHttpError('internal text', 409, 'mail_sign_in_other_account')
  }
  assert.deepEqual(await completeMailSignIn(back('state=s&code=c')), {
    userId: 'ana',
    teamId: 'team',
    error: 'mail_sign_in_other_account',
  })
  reply = () => ({ authorizeUrl: GOOGLE })
  await start()
  session.abort()
  calls = []
  assert.deepEqual(await completeMailSignIn(back('state=s&code=c')), {
    error: 'mail_sign_in_expired',
  })
  assert.deepEqual(calls, [])
  assert.equal(await completeMailSignIn('https://evil.example/mail-sign-in-callback'), null)
})

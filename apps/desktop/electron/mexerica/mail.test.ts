// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

class AtlasHttpError extends Error {
  readonly status: number
  readonly code?: string

  constructor(message: string, status: number, code?: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

const calls: unknown[][] = []
let refusal: AtlasHttpError | null = null

mock.module('electron', { namedExports: { BrowserWindow: {}, dialog: {} } })
mock.module('../agent/http.ts', {
  namedExports: {
    AtlasHttpError,
    agentAccount: async () => ({ userId: 'ana', api: 'https://api.example.invalid', token: 't' }),
    callJson: async (...args: unknown[]) => {
      calls.push(args)
      if (refusal) throw refusal

      return { accounts: [] }
    },
  },
})
mock.module('../account-request.ts', {
  namedExports: {
    accountFailure: (_account: unknown, error: unknown) => error,
    accountSignal: () => undefined,
    stillCurrent: () => undefined,
  },
})
const { runMail } = await import('./mail.ts')

test('a page left open for another account asks the server nothing', async () => {
  calls.length = 0

  await assert.rejects(runMail('someone-else', 'team', { kind: 'accounts' }), /account changed/u)
  assert.deepEqual(calls, [])
})

test('a server without E-mail answers null for the state and nothing else', async () => {
  refusal = new AtlasHttpError('not found', 404)

  assert.equal(await runMail('ana', 'team', { kind: 'state' }), null)
  await assert.rejects(runMail('ana', 'team', { kind: 'accounts' }))
  refusal = null
})

test('a refused connection keeps the code and none of the server\u2019s text', async () => {
  refusal = new AtlasHttpError('login ana app-password failed', 422, 'mail_sign_in_failed')

  await assert.rejects(
    runMail('ana', 'team', {
      kind: 'connect',
      body: {
        address: 'ana@example.com',
        displayName: '',
        password: 'app-password',
        imap: { host: 'imap.example.com', port: 993, security: 'tls' },
        smtp: { host: 'smtp.example.com', port: 465, security: 'tls' },
      },
    }),
    (error: AtlasHttpError) =>
      error.code === 'mail_sign_in_failed' && !error.message.includes('app-password'),
  )
  refusal = null
})

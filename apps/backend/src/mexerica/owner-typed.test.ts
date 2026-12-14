import { expect, test } from 'bun:test'

import { fromSignedInApp, keepsOwnerRequest, withSessionProof } from './owner-typed'

const request = (values: { sessionId?: string; cliToken?: object; agentRun?: true }) => ({
  get: (key: 'sessionId' | 'cliToken' | 'agentRun') => values[key],
})
const app = request({ sessionId: 'app-session' })
const cli = request({ sessionId: 'app-session', cliToken: { id: 'token-1' } })
const bare = request({})
const run = request({ sessionId: 'app-session', agentRun: true })

test('only a request with an app session and no CLI or agent token is the signed-in app', () => {
  expect(fromSignedInApp(app)).toBe(true)
  expect(fromSignedInApp(cli)).toBe(false)
  expect(fromSignedInApp(bare)).toBe(false)
  expect(fromSignedInApp(run)).toBe(false)
})

test('a waiting send gets its proof from the server, and only from the signed-in app', () => {
  expect(withSessionProof(app, { locale: 'pt-BR' })).toEqual({ locale: 'pt-BR', signedIn: true })
  expect(withSessionProof(cli, { locale: 'pt-BR' })).toEqual({ locale: 'pt-BR' })
  expect(withSessionProof(bare, { locale: 'pt-BR' })).toEqual({ locale: 'pt-BR' })
  // Whatever a client sends in its place is dropped by the token path and overwritten by the app's.
  expect(withSessionProof(bare, { signedIn: undefined })).not.toHaveProperty('signedIn', true)
})

test('text keeps a turn its stamp only when every part of it is proven typed in the signed-in app', () => {
  expect(keepsOwnerRequest(app, null)).toBe(true)
  expect(keepsOwnerRequest(app, { chat: { signedIn: true } })).toBe(true)
  // A message queued before the proof existed, or sent with a token: uncertain, never trusted.
  expect(keepsOwnerRequest(app, { chat: {} })).toBe(false)
  expect(keepsOwnerRequest(app, {})).toBe(false)
  expect(keepsOwnerRequest(cli, { chat: { signedIn: true } })).toBe(false)
  expect(keepsOwnerRequest(bare, null)).toBe(false)
})

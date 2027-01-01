import { createHash } from 'node:crypto'

import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { signInSocial } from '@/lib/identity/social'
import { completeNativeSession, registerNativeSession } from '@/lib/native-auth'
import { useDb } from '@/lib/test/doubles/db'
import {
  captureAccountSocialLink,
  readyAccountSocialLink,
  completeGoogleLink,
  googleLinkStatus,
  startGoogleLink,
  unlinkGoogle,
} from '@/mexerica/google-link'
import { googleOwnsAddress } from '@/mexerica/google-signup'

type Doc = Record<string, unknown>
const docs = new Map<string, Doc[]>()
const matches = (doc: Doc, filter: Doc) =>
  Object.entries(filter).every(([key, value]) => {
    if (value && typeof value === 'object' && '$gt' in value)
      return doc[key] instanceof Date && doc[key].getTime() > (value.$gt as Date).getTime()
    if (value && typeof value === 'object' && '$exists' in value)
      return (doc[key] !== undefined) === value.$exists

    return String(doc[key]) === String(value)
  })
const list = (name: string) => docs.get(name) ?? (docs.set(name, []), docs.get(name)!)

useDb({
  db: () => ({
    collection: (name: string) => ({
      createIndex: async () => 'index',
      findOne: async (filter: Doc) => list(name).find((doc) => matches(doc, filter)) ?? null,
      insertOne: async (doc: Doc) => {
        list(name).push(doc)
      },
      updateOne: async (filter: Doc, update: { $set?: Doc; $unset?: Doc }) => {
        const doc = list(name).find((item) => matches(item, filter))

        if (doc) {
          Object.assign(doc, update.$set)
          for (const key of Object.keys(update.$unset ?? {})) delete doc[key]
        }

        return { matchedCount: doc ? 1 : 0 }
      },
      findOneAndUpdate: async (filter: Doc, update: { $set: Doc }) => {
        const doc = list(name).find((item) => matches(item, filter))

        if (!doc) return null
        Object.assign(doc, update.$set)

        return doc
      },
      findOneAndDelete: async (filter: Doc) => {
        const index = list(name).findIndex((doc) => matches(doc, filter))

        return index < 0 ? null : list(name).splice(index, 1)[0]
      },
      deleteOne: async (filter: Doc) => {
        const index = list(name).findIndex((doc) => matches(doc, filter))

        if (index >= 0) list(name).splice(index, 1)
      },
      deleteMany: async (filter: Doc) => {
        docs.set(
          name,
          list(name).filter((doc) => !matches(doc, filter)),
        )
      },
    }),
  }),
})

const original = { ...config.auth.google }

beforeEach(() => {
  docs.clear()
  config.auth.google.clientId = 'client'
  config.auth.google.clientSecret = 'secret'
})
afterEach(() => {
  Object.assign(config.auth.google, original)
})

const account = (extra: Doc = {}) => {
  const doc: Doc = {
    _id: new ObjectId(),
    email: 'ana@empresa.com.br',
    name: 'Ana',
    username: 'ana',
    avatarURL: '',
    language: 'en-US',
    createdAt: new Date(),
    updatedAt: new Date(),
    ...extra,
  }

  list('users').push(doc)

  return doc
}
const idOf = (doc: Doc) => String(doc._id)
const verifier = 'v'.repeat(43)

async function register() {
  const { handle } = await registerNativeSession({
    redirectUri: 'http://127.0.0.1:50000/callback',
    codeChallenge: createHash('sha256').update(verifier).digest('base64url'),
    codeChallengeMethod: 'S256',
    clientState: 'state',
  })

  return handle
}
const claims = (extra: Doc = {}) => ({
  sub: 'google-sub',
  email: 'ana@empresa.com.br',
  email_verified: true,
  ...extra,
})

/** The app's side of a link up to the browser's return, then the code the loopback receives. */
async function returnFromGoogle(user: Doc, sessionId: string, google = claims()) {
  const handle = await register()

  await startGoogleLink(idOf(user), sessionId, handle)
  const captured = await captureAccountSocialLink('google', handle, google)

  expect(captured?.user.id).toBe(idOf(user))
  await readyAccountSocialLink(handle, 'google', google.sub, idOf(user), captured!.user.email)
  const code = (await completeNativeSession(handle, idOf(user), new Date(), 'social-link'))!
    .deliveryCode

  return { handle, code }
}

describe('who may start an account with Google', () => {
  test('Google runs gmail.com and googlemail.com only, in any letter case', () => {
    for (const email of ['a@gmail.com', 'A@GMAIL.com', 'a@googlemail.com'])
      expect(googleOwnsAddress(email)).toBe(true)
    for (const email of ['a@empresa.com', 'a@gmail.com.evil.com', 'a@mail.gmail.com', 'nope'])
      expect(googleOwnsAddress(email)).toBe(false)
  })

  test('a new Gmail account is created', async () => {
    const { user } = await signInSocial('google', {
      sub: 'g1',
      email: 'Nova@Gmail.com',
      email_verified: true,
    })

    expect(user.email).toBe('nova@gmail.com')
  })

  test('a new account on another domain is refused and nothing is stored', async () => {
    await expect(
      signInSocial('google', { sub: 'g2', email: 'nova@empresa.com', email_verified: true }),
    ).rejects.toMatchObject({ status: 403, code: 'google_signup_needs_code' })
    expect(list('users')).toHaveLength(0)
  })

  test('an existing account is never joined by email, Gmail or not', async () => {
    account({ email: 'ana@gmail.com' })
    account({ email: 'bia@empresa.com' })
    for (const email of ['ana@gmail.com', 'bia@empresa.com'])
      await expect(
        signInSocial('google', { sub: 'g3', email, email_verified: true }),
      ).rejects.toMatchObject({ status: 409, code: 'account_exists' })
  })
})

describe('connecting Google from the account', () => {
  test('the finished request joins Google to the account, and Google then signs in by id', async () => {
    const user = account()
    const { handle, code } = await returnFromGoogle(user, 'session-1')

    expect(user.googleID).toBeUndefined()
    expect(
      await completeGoogleLink(idOf(user), 'session-1', { handle, codeVerifier: verifier, code }),
    ).toEqual({
      linked: true,
    })
    expect(user.googleID).toBe('google-sub')
    expect(await googleLinkStatus(idOf(user))).toEqual({ available: true, linked: true })
    expect((await signInSocial('google', { sub: 'google-sub' })).user.id).toBe(idOf(user))
    const events = list('mexerica_google_links').filter((doc) => doc.kind === 'event')

    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      action: 'linked',
      userId: idOf(user),
      sessionId: 'session-1',
    })
    expect(JSON.stringify(events)).not.toContain('google-sub')
  })

  test('another session cannot finish the request, and it does not survive the attempt', async () => {
    const user = account()
    const { handle, code } = await returnFromGoogle(user, 'session-1')

    await expect(
      completeGoogleLink(idOf(user), 'session-2', { handle, codeVerifier: verifier, code }),
    ).rejects.toMatchObject({ code: 'invalid_handle' })
    expect(user.googleID).toBeUndefined()
  })

  test('a signed-in person other than the one who asked cannot finish it', async () => {
    const user = account()
    const other = account({ email: 'bia@empresa.com', username: 'bia' })
    const { handle, code } = await returnFromGoogle(user, 'session-1')

    await expect(
      completeGoogleLink(idOf(other), 'session-1', { handle, codeVerifier: verifier, code }),
    ).rejects.toMatchObject({ status: 403 })
    expect(other.googleID).toBeUndefined()
    expect(user.googleID).toBeUndefined()
  })

  test('a wrong verifier does not finish it, and a finished request cannot be used twice', async () => {
    const user = account()
    const { handle, code } = await returnFromGoogle(user, 'session-1')

    await expect(
      completeGoogleLink(idOf(user), 'session-1', { handle, codeVerifier: 'x'.repeat(43), code }),
    ).rejects.toBeDefined()
    expect(user.googleID).toBeUndefined()
    await completeGoogleLink(idOf(user), 'session-1', { handle, codeVerifier: verifier, code })
    await expect(
      completeGoogleLink(idOf(user), 'session-1', { handle, codeVerifier: verifier, code }),
    ).rejects.toBeDefined()
  })

  test('the Google email must be the account email, verified', async () => {
    const user = account()

    for (const google of [
      claims({ email: 'outra@empresa.com.br' }),
      claims({ email_verified: false }),
      claims({ email_verified: undefined }),
      claims({ email: undefined }),
    ]) {
      const handle = await register()

      await startGoogleLink(idOf(user), 'session-1', handle)
      await expect(captureAccountSocialLink('google', handle, google)).rejects.toMatchObject({
        code: 'google_email_mismatch',
      })
      expect(list('mexerica_google_links').filter((doc) => doc.kind === 'request')).toHaveLength(0)
    }
    expect(user.googleID).toBeUndefined()
  })

  test('the email is compared in lowercase, as the account stores it', async () => {
    const user = account()
    const { handle, code } = await returnFromGoogle(
      user,
      'session-1',
      claims({ email: 'Ana@Empresa.com.br' }),
    )

    await completeGoogleLink(idOf(user), 'session-1', { handle, codeVerifier: verifier, code })
    expect(user.googleID).toBe('google-sub')
  })

  test('a Google id already on another account is refused', async () => {
    account({ email: 'bia@empresa.com', googleID: 'google-sub' })
    const user = account()
    const handle = await register()

    await startGoogleLink(idOf(user), 'session-1', handle)
    await expect(captureAccountSocialLink('google', handle, claims())).rejects.toMatchObject({
      status: 409,
      code: 'google_in_use',
    })
  })

  test('a deleted account or one being closed cannot connect', async () => {
    const gone = account({ deletedAt: new Date() })

    await expect(startGoogleLink(idOf(gone), 's', await register())).rejects.toMatchObject({
      status: 404,
    })
    const closing = account({ email: 'c@empresa.com', username: 'c' })

    list('account_deletion_requests').push({ _id: idOf(closing), status: 'requested' })
    await expect(startGoogleLink(idOf(closing), 's', await register())).rejects.toMatchObject({
      code: 'account_closing',
    })
  })

  test('an account deleted before the last step keeps no Google id', async () => {
    const user = account()
    const { handle, code } = await returnFromGoogle(user, 'session-1')

    user.deletedAt = new Date()
    await expect(
      completeGoogleLink(idOf(user), 'session-1', { handle, codeVerifier: verifier, code }),
    ).rejects.toBeDefined()
    expect(user.googleID).toBeUndefined()
  })

  test('without a request, or with another provider, the return is an ordinary sign-in or refused', async () => {
    const user = account()

    expect(await captureAccountSocialLink('google', await register(), claims())).toBeNull()
    const handle = await register()

    await startGoogleLink(idOf(user), 'session-1', handle)
    await expect(captureAccountSocialLink('apple', handle, claims())).rejects.toMatchObject({
      code: 'invalid_handle',
    })
  })

  test('nothing starts while Google is off or when it is already connected', async () => {
    const user = account({ googleID: 'already' })

    await expect(startGoogleLink(idOf(user), 's', await register())).rejects.toMatchObject({
      code: 'google_already_linked',
    })
    config.auth.google.clientSecret = undefined
    await expect(startGoogleLink(idOf(user), 's', await register())).rejects.toMatchObject({
      status: 503,
    })
  })

  test('disconnecting removes the Google id, keeps the account and is recorded', async () => {
    const user = account({ googleID: 'google-sub', passwordHash: 'hash' })

    expect(await unlinkGoogle(idOf(user), 'session-1')).toEqual({ linked: false })
    expect(user.googleID).toBeUndefined()
    expect(list('users')).toHaveLength(1)
    expect(list('mexerica_google_links')[0]).toMatchObject({ action: 'unlinked' })
    await expect(unlinkGoogle(idOf(user), 'session-1')).rejects.toMatchObject({
      code: 'google_not_linked',
    })
  })
})

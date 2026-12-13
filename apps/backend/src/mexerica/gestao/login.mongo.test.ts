import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto'

import { isoCBOR } from '@simplewebauthn/server/helpers'
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'
import { useEmail } from '@/lib/test/doubles/email'

const mails: string[] = []

useEmail({
  isEmailConfigured: () => true,
  sendEmail: (input) => {
    mails.push(input.text)

    return Promise.resolve()
  },
})

const { finishGestaoPasskey, gestaoLogins, requestGestaoCode, verifyGestaoCode } =
  await import('./login')
const { gestaoOperators, grantOperator } = await import('./operators')
const { findGestaoSession, gestaoSessions } = await import('./sessions')
const { setupEmailOtpIndexes } = await import('@/lib/email-otp')

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const tag = randomBytes(5).toString('hex')
const ORIGIN = 'https://gestao.example.test'
const NOW = new Date()
const owner = new ObjectId()
const viewerNoKey = new ObjectId()
const stranger = new ObjectId()
const mail = (name: string) => `${name}.${tag}@example.com`
const users = () => db().collection<Record<string, unknown>>('users')
const b64 = (bytes: Uint8Array | Buffer) => Buffer.from(bytes).toString('base64url')

function makeKey() {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const jwk = publicKey.export({ format: 'jwk' })
  const cose = isoCBOR.encode(
    new Map<number, number | Uint8Array>([
      [1, 2],
      [3, -7],
      [-1, 1],
      [-2, Buffer.from(jwk.x!, 'base64url')],
      [-3, Buffer.from(jwk.y!, 'base64url')],
    ]),
  )
  const id = b64(randomBytes(16))

  return {
    id,
    privateKey,
    stored: { id, publicKey: b64(cose), counter: 0, name: 'key', createdAt: NOW },
  }
}

const ownerKey = makeKey()
const strangerKey = makeKey()

/** What a browser and an authenticator would send back, signed for real. */
function assertion(
  key: ReturnType<typeof makeKey>,
  challenge: string,
  options: { origin?: string; rpId?: string; flags?: number; counter?: number } = {},
) {
  const rpIdHash = createHash('sha256')
    .update(options.rpId ?? config.webauthn.rpId)
    .digest()
  const counter = Buffer.alloc(4)

  counter.writeUInt32BE(options.counter ?? 0)
  const authData = Buffer.concat([rpIdHash, Buffer.from([options.flags ?? 0x05]), counter])
  const clientData = Buffer.from(
    JSON.stringify({
      type: 'webauthn.get',
      challenge,
      origin: options.origin ?? ORIGIN,
      crossOrigin: false,
    }),
  )
  const signature = sign(
    'sha256',
    Buffer.concat([authData, createHash('sha256').update(clientData).digest()]),
    key.privateKey,
  )

  return {
    id: key.id,
    rawId: key.id,
    type: 'public-key',
    clientExtensionResults: {},
    response: {
      clientDataJSON: b64(clientData),
      authenticatorData: b64(authData),
      signature: b64(signature),
    },
  }
}

describe.skipIf(!mongoEnabled)('management area sign-in', () => {
  beforeAll(async () => {
    await connectDb()
    await setupEmailOtpIndexes()
    const base = { avatarURL: '', username: '', language: 'pt-BR', createdAt: NOW, updatedAt: NOW }

    await users().insertMany([
      {
        ...base,
        _id: owner,
        email: mail('owner'),
        name: 'Owner',
        mfa: { enabled: true, passkeys: [ownerKey.stored] },
      },
      { ...base, _id: viewerNoKey, email: mail('nokey'), name: 'No key' },
      {
        ...base,
        _id: stranger,
        email: mail('stranger'),
        name: 'Stranger',
        mfa: { enabled: true, passkeys: [strangerKey.stored] },
      },
    ])
    for (const id of [owner, viewerNoKey])
      await grantOperator({
        userId: id.toHexString(),
        role: 'owner',
        grantedBy: 'server',
        expiresAt: new Date(NOW.getTime() + 86_400_000),
        now: NOW,
      })
  })

  afterAll(async () => {
    const ids = [owner, viewerNoKey, stranger]

    await users().deleteMany({ _id: { $in: ids } })
    await gestaoOperators().deleteMany({ userId: { $in: ids.map((id) => id.toHexString()) } })
    await gestaoSessions().deleteMany({ userId: { $in: ids.map((id) => id.toHexString()) } })
    await gestaoLogins().deleteMany({ userId: { $in: ids.map((id) => id.toHexString()) } })
    await closeDb()
  })

  test('a code goes only to a live account with a live grant, and a failure is just "skipped"', async () => {
    const sent: string[] = []
    const send = (to: string) => {
      sent.push(to)

      return Promise.resolve()
    }

    expect(await requestGestaoCode(mail('owner').toUpperCase(), undefined, NOW, send)).toBe('sent')
    expect(await requestGestaoCode(mail('stranger'), undefined, NOW, send)).toBe('skipped')
    expect(await requestGestaoCode('nobody@example.com', undefined, NOW, send)).toBe('skipped')
    expect(await requestGestaoCode('', undefined, NOW, send)).toBe('skipped')
    expect(
      await requestGestaoCode(mail('owner'), undefined, NOW, () =>
        Promise.reject(new Error('cooldown')),
      ),
    ).toBe('skipped')
    expect(sent).toEqual([mail('owner')])
  })

  test('the whole way in: code by e-mail, then the passkey the options ask for', async () => {
    await db().collection('email_otps').deleteMany({ scope: 'gestao' })
    mails.length = 0
    expect(await requestGestaoCode(mail('owner'), '203.0.113.9', NOW)).toBe('sent')
    const code = /\b(\d{6})\b/.exec(mails[0] ?? '')?.[1] ?? ''

    expect(mails[0]).toContain('gestão do Mexerica')
    const pending = await verifyGestaoCode(mail('owner'), code, NOW)
    const options = pending?.options as {
      challenge: string
      rpId: string
      userVerification: string
      allowCredentials: { id: string }[]
    }

    expect(options).toMatchObject({ rpId: config.webauthn.rpId, userVerification: 'required' })
    expect(options.allowCredentials.map((c) => c.id)).toEqual([ownerKey.id])
    expect(await verifyGestaoCode(mail('owner'), code, NOW)).toBeNull()
    const session = await finishGestaoPasskey(
      pending!.login,
      assertion(ownerKey, options.challenge, { counter: 100 }),
      ORIGIN,
      NOW,
    )

    expect(await findGestaoSession(session?.token, NOW)).toMatchObject({
      userId: owner.toHexString(),
    })
  })

  test('a wrong code, a missing one, or an operator without a passkey all fail the same way', async () => {
    expect(await verifyGestaoCode(mail('owner'), '000000', NOW)).toBeNull()
    expect(await verifyGestaoCode('nobody@example.com', '000000', NOW)).toBeNull()
    expect(await verifyGestaoCode(mail('nokey'), 'abc', NOW)).toBeNull()
  })

  test('the right passkey, signed for this address with the person verified, starts a session once', async () => {
    const login = randomBytes(32).toString('base64url')
    const challenge = b64(randomBytes(32))

    await gestaoLogins().insertOne({
      _id: new ObjectId(),
      tokenHash: createHash('sha256').update(login).digest('hex'),
      userId: owner.toHexString(),
      challenge,
      createdAt: NOW,
      expiresAt: new Date(NOW.getTime() + 300_000),
    })
    const answer = assertion(ownerKey, challenge, { counter: 101 })
    const session = await finishGestaoPasskey(login, answer, ORIGIN, NOW)

    expect(session?.token).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(await findGestaoSession(session!.token, NOW)).toMatchObject({
      userId: owner.toHexString(),
    })
    expect(await finishGestaoPasskey(login, answer, ORIGIN, NOW)).toBeNull()
    const row = await users().findOne({ _id: owner })

    expect((row?.mfa as { passkeys: { counter: number }[] }).passkeys[0]!.counter).toBe(101)
  })

  async function attempt(
    key: ReturnType<typeof makeKey>,
    options: Parameters<typeof assertion>[2] = {},
    origin = ORIGIN,
  ) {
    const login = randomBytes(32).toString('base64url')
    const challenge = b64(randomBytes(32))

    await gestaoLogins().insertOne({
      _id: new ObjectId(),
      tokenHash: createHash('sha256').update(login).digest('hex'),
      userId: owner.toHexString(),
      challenge,
      createdAt: NOW,
      expiresAt: new Date(NOW.getTime() + 300_000),
    })
    const first = await finishGestaoPasskey(login, assertion(key, challenge, options), origin, NOW)
    // Spent on the first try, right or wrong.
    const again = await finishGestaoPasskey(
      login,
      assertion(ownerKey, challenge, { counter: 99 }),
      ORIGIN,
      NOW,
    )

    expect(again).toBeNull()

    return first
  }

  test('an answer made on another subdomain, or for another relying party, is refused', async () => {
    expect(
      await attempt(ownerKey, { origin: 'https://other.mexerica.app', counter: 105 }),
    ).toBeNull()
    expect(await attempt(ownerKey, { origin: 'https://web.mexerica.app', counter: 105 })).toBeNull()
    expect(await attempt(ownerKey, { rpId: 'evil.example', counter: 105 })).toBeNull()
  })

  test('an answer without the person verified is refused', async () => {
    expect(await attempt(ownerKey, { flags: 0x01, counter: 106 })).toBeNull()
  })

  test("another account's passkey is refused, even a valid one", async () => {
    expect(await attempt(strangerKey, { counter: 1 })).toBeNull()
  })

  test('a counter that does not move forward is refused', async () => {
    expect(await attempt(ownerKey, { counter: 101 })).toBeNull()
    expect(await attempt(ownerKey, { counter: 0 })).toBeNull()
    expect(await attempt(ownerKey, { counter: 107 })).not.toBeNull()
  })

  test('an expired or unknown login starts nothing', async () => {
    const login = randomBytes(32).toString('base64url')
    const challenge = b64(randomBytes(32))

    await gestaoLogins().insertOne({
      _id: new ObjectId(),
      tokenHash: createHash('sha256').update(login).digest('hex'),
      userId: owner.toHexString(),
      challenge,
      createdAt: NOW,
      expiresAt: new Date(NOW.getTime() - 1),
    })
    expect(
      await finishGestaoPasskey(
        login,
        assertion(ownerKey, challenge, { counter: 50 }),
        ORIGIN,
        NOW,
      ),
    ).toBeNull()
    expect(
      await finishGestaoPasskey(randomBytes(32).toString('base64url'), {}, ORIGIN, NOW),
    ).toBeNull()
    expect(await finishGestaoPasskey('short', {}, ORIGIN, NOW)).toBeNull()
  })
})

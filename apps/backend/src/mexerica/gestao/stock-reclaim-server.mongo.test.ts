import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto'

import { isoCBOR } from '@simplewebauthn/server/helpers'
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'

import { registerMachine } from '../cloud-stock/machines'
import { stockMachines } from '../cloud-stock/store'

import { NOW, OWNER_TOKEN, setup, signedRequest } from './app-test-support'
import { confirmations } from './confirmations'
import { gestaoOperators, grantOperator } from './operators'

const b64 = (bytes: Uint8Array | Buffer) => Buffer.from(bytes).toString('base64url')
const ORIGIN = 'https://panel.example.test'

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

test('the configured management owner can reach reclaim with the default operation wiring', async () => {
  const { app } = setup({ moderationOperator: 'u-owner' })
  const response = await app.fetch(
    signedRequest('/v1/stock/reclaim', { method: 'POST', session: OWNER_TOKEN, body: '{}' }),
  )

  expect(response.status).toBe(400)
  expect(await response.json()).toMatchObject({ error: { code: 'invalid_id' } })
})

describe.skipIf(!process.env.TEST_MONGODB_URI)(
  'taking a machine back with the default wiring',
  () => {
    const owner = new ObjectId()
    const userId = owner.toHexString()
    const key = makeKey()
    const machines: string[] = []
    const { app } = setup({
      sessions: { [OWNER_TOKEN]: { id: 's-reclaim-server', userId, passkeyAt: NOW } },
      grants: { [userId]: { id: 'op-reclaim-server', userId, role: 'owner' } },
    })
    const post = async (path: string, body: object) => {
      const response = await app.fetch(
        signedRequest(path, { method: 'POST', session: OWNER_TOKEN, body: JSON.stringify(body) }),
      )

      return { status: response.status, body: (await response.json()) as Record<string, unknown> }
    }
    const held = async () => {
      const reference = `contract-${randomBytes(5).toString('hex')}`
      const id = await registerMachine(
        { provider: 'provider-a', providerRef: reference, region: 'eu' },
        NOW,
      )

      machines.push(id)
      await stockMachines().updateOne({ _id: id }, { $set: { orderId: `erased-${id}` } })

      return { id, reference }
    }
    const proofFor = async (machine: { id: string; reference: string }) => {
      const asked = await post('/v1/stock/reclaim/ask', machine)

      expect(asked.status).toBe(200)
      const { ticket, options } = asked.body as { ticket: string; options: { challenge: string } }

      return { ticket, response: assertion(key, options.challenge) }
    }

    beforeAll(async () => {
      await connectDb()
      await db()
        .collection('users')
        .insertOne({
          _id: owner,
          email: `reclaim.${userId}@example.com`,
          name: 'Owner',
          username: '',
          avatarURL: '',
          language: 'en',
          createdAt: NOW,
          updatedAt: NOW,
          mfa: { enabled: true, passkeys: [key.stored] },
        })
      await grantOperator({
        userId,
        role: 'owner',
        grantedBy: 'server',
        expiresAt: new Date(NOW.getTime() + 86_400_000),
        now: NOW,
      })
    })

    afterAll(async () => {
      await db().collection('users').deleteOne({ _id: owner })
      await gestaoOperators().deleteMany({ userId })
      await confirmations().deleteMany({ operatorUserId: userId })
      await stockMachines().deleteMany({ _id: { $in: machines } })
      await closeDb()
    })

    test('a signed passkey frees only the machine it was asked for, once', async () => {
      const [first, second] = [await held(), await held()]
      const refused = { status: 400, body: { error: { code: 'confirmation_required' } } }

      expect(await post('/v1/stock/reclaim', first)).toEqual(refused)
      expect(await post('/v1/stock/reclaim', { ...first, passkey: 'anything' })).toEqual(refused)
      const forFirst = await proofFor(first)

      expect(await post('/v1/stock/reclaim', { ...second, passkey: forFirst })).toEqual(refused)
      expect(await post('/v1/stock/reclaim', { ...first, passkey: forFirst })).toEqual(refused)
      const passkey = await proofFor(first)

      expect(await post('/v1/stock/reclaim', { ...first, passkey })).toMatchObject({
        status: 200,
        body: { machineId: first.id, alreadyReclaimed: false },
      })
      expect(await post('/v1/stock/reclaim', { ...first, passkey })).toEqual(refused)
      expect(await stockMachines().findOne({ _id: first.id })).toMatchObject({
        reentryRequired: true,
        verified: false,
      })
      expect((await stockMachines().findOne({ _id: second.id }))?.orderId).toBe(
        `erased-${second.id}`,
      )
    })
  },
)

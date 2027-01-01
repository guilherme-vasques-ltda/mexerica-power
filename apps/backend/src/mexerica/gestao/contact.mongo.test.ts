import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto'

import { isoCBOR } from '@simplewebauthn/server/helpers'
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'
import { useEmail } from '@/lib/test/doubles/email'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const tag = randomBytes(5).toString('hex')
const ORIGIN = 'https://panel.example.test'
const NOW = new Date()
const b64 = (bytes: Uint8Array | Buffer) => Buffer.from(bytes).toString('base64url')

const owner = new ObjectId()
const person = new ObjectId()
const id = person.toHexString()
const operatorID = owner.toHexString()
const email = `member.${tag}@example.com`
const other = `member2.${tag}@example.com`
const operatorMail = `operator.${tag}@example.com`
const sent: { text: string; to: string; html: string }[] = []
let refuse: string | undefined

useEmail({
  isEmailConfigured: () => true,
  sendEmail: async (mail) => {
    if (mail.to === refuse) throw new Error('synthetic recipient rejection')
    sent.push(mail)
  },
})
const { setup, signedRequest, OWNER_TOKEN, NOW: ENTRY_TIME } = await import('./app-test-support')
const { setupEmailOtpIndexes, consumeEmailOtp } = await import('@/lib/email-otp')
const { grantOperator, gestaoOperators } = await import('./operators')
const { emailChange } = await import('./email-change')
const { users } = await import('@/lib/identity/shared')
const { gestaoAudit } = await import('./audit')
const { teamInvitations } = await import('@/models')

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

const key = makeKey()
const post = (
  app: ReturnType<typeof setup>['app'],
  action: string,
  body: Record<string, unknown>,
) =>
  app.fetch(
    signedRequest(`/v1/people/${action}`, {
      session: OWNER_TOKEN,
      method: 'POST',
      body: JSON.stringify(body),
    }),
  )
const entry = () =>
  setup({
    peopleEnabled: true,
    sessions: {
      [OWNER_TOKEN]: {
        id: 's-contact',
        userId: operatorID,
        passkeyAt: new Date('2099-03-20T12:00:00Z'),
      },
    },
    grants: { [operatorID]: { id: 'op-contact', userId: operatorID, role: 'owner' } },
  })

function challengeCode(address: string) {
  const mail = sent.findLast((m) => m.to === address)
  const code = mail?.text.match(/\b\d{6}\b/u)?.[0]

  if (!code) throw new Error('The synthetic mailbox got no challenge')

  return code
}
const submit = (path: string, fields: Record<string, string>) =>
  emailChange.request(`https://backend.example.test${path}`, {
    method: 'POST',
    headers: { 'sec-fetch-site': 'same-origin' },
    body: new URLSearchParams(fields),
  })

describe.skipIf(!mongoEnabled)(
  'people support via the signed server entry, real Mongo and a simulated mailbox',
  () => {
    const accounts = () => db().collection<Record<string, unknown>>('users')

    beforeAll(async () => {
      await connectDb()
      await setupEmailOtpIndexes()
      const user = {
        username: tag,
        avatarURL: '',
        name: 'Example',
        language: 'pt-BR',
        createdAt: NOW,
        updatedAt: NOW,
      }

      await accounts().insertMany([
        {
          ...user,
          _id: owner,
          email: operatorMail,
          mfa: { enabled: true, passkeys: [key.stored] },
        },
        {
          ...user,
          _id: person,
          email,
          username: `guest-${tag}`,
          passwordHash: await Bun.password.hash('test.initial.password'),
        },
      ])
      await grantOperator({
        userId: operatorID,
        role: 'owner',
        grantedBy: 'server',
        expiresAt: new Date('2100-01-01T00:00:00Z'),
      })
    })
    afterAll(async () => {
      await accounts().deleteMany({ _id: { $in: [owner, person] } })
      await gestaoOperators().deleteMany({ userId: { $in: [operatorID, id] } })
      await gestaoAudit().deleteMany({ 'target.id': id })
      await db()
        .collection('mexerica_gestao_confirmations')
        .deleteMany({ operatorUserId: operatorID })
      await closeDb()
    })
    async function expectOneCompletion(action: string, secrets: string[]) {
      const rows = await gestaoAudit().find({ action, 'target.id': id }).toArray()

      expect(rows).toHaveLength(1)
      expect(rows[0]).toMatchObject({
        operatorId: null,
        role: null,
        target: { kind: 'account', id },
        outcome: 'allowed',
      })
      for (const secret of secrets) expect(JSON.stringify(rows)).not.toContain(secret)
    }
    async function prepare(action: string, value = '', targetEmail = email) {
      const { app, entries } = entry()
      const payload = { id, email: targetEmail, action, value }
      const asked = await post(app, 'contact/ask', payload)

      if (asked.status !== 200) throw new Error(`Ask: ${asked.status} ${await asked.text()}`)
      const { ticket, options } = (await asked.json()) as {
        ticket: string
        options: { challenge: string }
      }
      const response = assertion(key, options.challenge)

      return {
        confirm: (patch = {}) =>
          post(app, 'contact/confirm', { ...payload, ticket, response, ...patch }),
        entries,
      }
    }

    test('roster and provider usage separate past membership, activity, payer and access', async () => {
      const { usageEvents } = await import('../metering/events')
      const { agentDevices } = await import('@/lib/agent/devices/store')
      const { teams } = await import('@/lib/identity/shared')
      const teamId = new ObjectId()
      const team = teamId.toHexString()
      const joinedAt = new Date(ENTRY_TIME.getTime() - 120000)
      const at = new Date(ENTRY_TIME.getTime() - 30000)
      const deviceId = `synthetic-${tag}`
      const { app } = entry()

      try {
        await db()
          .collection('teams')
          .insertOne({
            _id: teamId,
            name: `Synthetic team ${tag}`,
            ownerID: owner,
            createdAt: joinedAt,
            members: [
              { userId: owner, role: 'ADMIN', joinedAt },
              {
                userId: person,
                role: 'MEMBER',
                joinedAt,
                deletedAt: new Date(ENTRY_TIME.getTime() - 1000),
              },
            ],
          })
        const call = {
          provider: 'openrouter',
          model: 'anthropic/claude-sonnet-4',
          payerUserId: id,
          teamId: team,
          status: 'ok',
          at,
          keySource: 'own',
        }

        await db()
          .collection<Record<string, unknown> & { _id: string }>('mexerica_usage_events')
          .insertMany([
            { ...call, _id: `support-${tag}`, actorUserId: null },
            { ...call, _id: `actor-${tag}`, payerUserId: operatorID, actorUserId: id },
          ])
        await db()
          .collection('agent_devices')
          .insertOne({
            userId: id,
            deviceId,
            box: { provider: 'instabox' },
            agents: [
              {
                provider: 'codex',
                signedIn: true,
                label: 'synthetic-secret',
                apiKey: 'synthetic-secret',
                url: 'https://example.test/internal',
              },
            ],
            lastSeenAt: at,
          })
        const response = await post(app, 'team', { id: team })

        expect(response.status).toBe(200)
        expect(await response.json()).toMatchObject({
          team: {
            members: [
              {
                id: operatorID,
                owner: true,
                access: 'active',
                usedAt: null,
                paidAt: at.toISOString(),
              },
              { id, access: 'removed', usedAt: at.toISOString(), paidAt: at.toISOString() },
            ],
          },
        })
        const profile = await post(app, 'details', { id })

        expect(profile.status).toBe(200)
        const data = (await profile.json()) as {
          agents: { hosting: string }[]
          calls: { attribution: string }[]
          memberships: { access: string }[]
        }

        expect(data.calls.map((row) => row.attribution).sort((a, b) => a.localeCompare(b))).toEqual(
          ['actor', 'payer'],
        )
        expect(data.agents[0]?.hosting).toBe('managed')
        expect(JSON.stringify(data)).not.toContain('synthetic-secret')
        expect(JSON.stringify(data)).not.toContain('https://example.test/internal')
        expect(data.memberships[0]?.access).toBe('removed')
      } finally {
        await teams().deleteOne({ _id: teamId })
        await agentDevices().deleteMany({ userId: id, deviceId })
        await usageEvents().deleteMany({ teamId: team })
      }
    })

    test('a read-only grant cannot issue a challenge or view an unmasked roster', async () => {
      const viewer = setup({
        peopleEnabled: true,
        sessions: { [OWNER_TOKEN]: { id: 's-viewer', userId: operatorID, passkeyAt: ENTRY_TIME } },
        grants: { [operatorID]: { id: 'op-viewer', userId: operatorID, role: 'viewer' } },
      })

      for (const action of ['team', 'details', 'contact/ask', 'contact/confirm']) {
        expect(
          (await post(viewer.app, action, { id, email, action: 'password-code' })).status,
        ).toBe(403)
      }
      expect(sent).toHaveLength(0)
    })

    test('support never adds a password to an external account or acts on a pending deletion', async () => {
      const { app } = entry()
      const request = { id, email, action: 'password-code' }
      const pending = db().collection<{ _id: string }>('account_deletion_requests')

      try {
        await pending.insertOne({ _id: id })
        expect((await post(app, 'contact/ask', request)).status).toBe(409)
        await pending.deleteOne({ _id: id })
        for (const key of [
          'googleID',
          'appleID',
          'oidcID',
          'mexericaBlockedAt',
          'moderationSuspendedAt',
        ]) {
          await accounts().updateOne({ _id: person }, { $set: { [key]: NOW } })
          expect((await post(app, 'contact/ask', request)).status).toBe(409)
          await accounts().updateOne({ _id: person }, { $unset: { [key]: 1 } })
        }
        expect(sent).toHaveLength(0)
      } finally {
        await pending.deleteOne({ _id: id })
      }
    })

    test('a signed change is exact, spent once and audited without the text or recipient', async () => {
      const wrong = await prepare('message', 'Primeira versão')

      expect((await wrong.confirm({ value: 'Outra' })).status).toBe(409)
      expect((await wrong.confirm()).status).toBe(409)
      expect(sent).toHaveLength(0)
      const request = await prepare('message', 'Olá <em>exemplo</em>')
      const result = await request.confirm()

      if (result.status !== 200) throw new Error(`Confirm: ${result.status} ${await result.text()}`)
      expect(sent).toHaveLength(1)
      expect(sent[0]?.to).toBe(email)
      expect(sent[0]?.html).toContain('&lt;em&gt;exemplo&lt;/em&gt;')
      expect((await request.confirm()).status).toBe(409)
      expect(sent).toHaveLength(1)
      const audit = JSON.stringify(request.entries)

      expect(audit).toContain('people.message')
      expect(audit).not.toContain(email)
      expect(audit).not.toContain('Olá')
    })

    test('the reset code cannot sign in, resets once and fails if the account changes', async () => {
      const request = await prepare('password-code')

      expect((await request.confirm()).status).toBe(200)
      const fields = {
        email,
        code: challengeCode(email),
        password: randomBytes(20).toString('hex'),
      }

      await expect(consumeEmailOtp(email, fields.code)).rejects.toThrow()
      await accounts().updateOne({ _id: person }, { $set: { googleID: tag } })
      expect((await submit('/password', fields)).status).toBe(400)
      await accounts().updateOne({ _id: person }, { $unset: { googleID: 1 } })
      await accounts().updateOne(
        { _id: person },
        { $set: { passkeyChallenge: { value: 'stale', createdAt: NOW } } },
      )
      expect((await submit('/password', fields)).status).toBe(200)
      expect((await users().findOne({ _id: person }))?.passkeyChallenge).toBeUndefined()
      expect((await submit('/password', fields)).status).toBe(400)
      const user = await users().findOne({ _id: person })

      expect(await Bun.password.verify(fields.password, user!.passwordHash!)).toBe(true)
      await expectOneCompletion('people.password-changed', [email, fields.code, fields.password])
    })

    test('an undelivered second code leaves no valid pair', async () => {
      const { startChange } = await import('./email-change')
      const alias = `broken.${tag}@example.com`

      refuse = alias
      const initial = sent.length

      try {
        await expect(startChange(id, email, alias, '198.51.100.14')).rejects.toThrow()
        expect(sent).toHaveLength(initial + 1)
        const data = { from: email, to: alias, oldCode: challengeCode(email), newCode: '000000' }

        expect((await submit('/', data)).status).toBe(400)
      } finally {
        refuse = undefined
      }
    })

    test('the person proves both addresses and can only change once', async () => {
      const request = await prepare('change-email', other)

      expect((await request.confirm()).status).toBe(200)
      const fields = {
        from: email,
        to: other,
        oldCode: challengeCode(email),
        newCode: challengeCode(other),
      }

      const invitation = (inviteeEmail: string) => ({
        _id: new ObjectId(),
        teamId: new ObjectId(),
        inviterId: owner,
        invitedAt: NOW,
        inviteeEmail,
      })
      const invitations = [
        invitation(email),
        { ...invitation(email), acceptedAt: NOW },
        invitation(other),
        invitation(operatorMail),
      ]
      const ours = { _id: { $in: invitations.map((row) => row._id) } }

      await teamInvitations().insertMany(invitations)
      try {
        expect((await submit('/', { ...fields, to: operatorMail })).status).toBe(400)
        expect(await teamInvitations().countDocuments(ours)).toBe(4)
        expect((await submit('/', fields)).status).toBe(200)
        expect((await submit('/', fields)).status).toBe(400)
        expect((await users().findOne({ _id: person }))?.email).toBe(other)
        const left = await teamInvitations().find(ours).toArray()

        expect(new Set(left.map((row) => row.inviteeEmail))).toEqual(new Set([other, operatorMail]))
        await expectOneCompletion('people.email-changed', [
          email,
          other,
          fields.oldCode,
          fields.newCode,
        ])
      } finally {
        await teamInvitations().deleteMany(ours)
      }
    })
  },
)

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { issueEmailOtpCode } from '@/lib/email-otp'
import { errorHandler } from '@/lib/errors'
import { userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { createTeamForUser } from '@/lib/identity/teams'
import { requireAuth } from '@/middleware/auth'
import { channelRoutes } from '@/routes/agent/routes-channels'
import { auth } from '@/routes/auth'

import { LEGAL_PRIVACY_VERSION, LEGAL_TERMS_VERSION } from './store'

describe.skipIf(!process.env.TEST_MONGODB_URI)('versioned legal consent and legacy Android', () => {
  const app = new Hono()
  const accountIds: ObjectId[] = []
  const teamIds: ObjectId[] = []
  const receipt = {
    version: '2026-12-28.2',
    accepted: true,
    acceptedAt: new Date('2026-12-20T00:00:00Z'),
    updatedAt: new Date('2026-12-20T00:00:00Z'),
  }

  app.onError(errorHandler)
  app.route('/auth', auth)
  app.use('/agent/*', requireAuth)
  app.route('/agent', channelRoutes)

  beforeAll(connectDb)
  afterAll(async () => {
    await agentMessages().deleteMany({ teamId: { $in: teamIds.map(String) } })
    await agentConversations().deleteMany({ teamId: { $in: teamIds.map(String) } })
    await userSessions().deleteMany({ userId: { $in: accountIds.map(String) } })
    await teams().deleteMany({ _id: { $in: teamIds } })
    await users().deleteMany({ _id: { $in: accountIds } })
    await closeDb()
  })

  for (const existing of [true, false]) {
    test(`${existing ? 'existing' : 'new'} account can sign in, post and sign out without renewing silently`, async () => {
      const marker = new ObjectId().toHexString()
      const email = `consent-${marker}@example.com`
      const oldConsent = existing ? { terms: receipt, privacy: receipt } : undefined
      let token = ''
      const request = (method: string, route: string, body?: unknown, modern = false) =>
        app.request(route, {
          method,
          headers: {
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            'Content-Type': 'application/json',
            'x-mexerica-ai-consent-version': '2026-11-23',
            'x-nuphos-ai-consent-version': '2026-11-23',
            ...(modern ? { 'x-mexerica-legal-consent': '1' } : {}),
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        })

      if (oldConsent) {
        const id = new ObjectId()

        accountIds.push(id)
        await users().insertOne({
          _id: id,
          email,
          name: 'Test account',
          username: `consent-${marker}`,
          avatarURL: '',
          language: 'pt-BR',
          legalConsent: oldConsent,
          createdAt: new Date(),
          updatedAt: new Date(),
        })
      }
      const signIn = await request('POST', '/auth/email/verify-code', {
        email,
        code: await issueEmailOtpCode(email),
      })

      expect(signIn.status).toBe(200)
      const signedIn = (await signIn.json()) as { token: string; user: { id: string } }
      const id = new ObjectId(signedIn.user.id)

      if (!existing) accountIds.push(id)
      token = signedIn.token
      expect((await request('GET', '/auth/me')).status).toBe(200)
      expect(
        (await request('PUT', '/auth/ai-consent', { version: '2026-11-23', accepted: true }))
          .status,
      ).toBe(200)
      const { id: teamId } = await createTeamForUser(signedIn.user.id, `Test team ${marker}`)

      teamIds.push(new ObjectId(teamId))
      const chat = await request('POST', '/agent/channels', { teamId, title: 'Test chat' })

      expect(chat.status).toBe(201)
      const { sessionId } = (await chat.json()) as { sessionId: string }
      const path = `/agent/conversations/${sessionId}/channel-messages`
      const message = { teamId, text: 'A synthetic test message', id: marker }

      expect((await request('POST', path, message, true)).status).toBe(403)
      expect((await request('POST', path, message)).status).toBe(201)
      expect(await agentMessages().findOne({ sessionId, messageId: marker })).not.toBeNull()
      expect((await users().findOne({ _id: id }))?.legalConsent).toEqual(oldConsent)
      const status = await request('GET', '/auth/legal-consent', undefined, true)

      expect(await status.json()).toMatchObject({
        allAccepted: false,
        terms: { accepted: false, requiredVersion: LEGAL_TERMS_VERSION },
        privacy: { accepted: false, requiredVersion: LEGAL_PRIVACY_VERSION },
      })
      const accept = (doc: 'terms' | 'privacy', version: string) =>
        request('PUT', '/auth/legal-consent', { [doc]: { version, accepted: true } }, true)

      expect((await accept('terms', LEGAL_TERMS_VERSION)).status).toBe(200)
      expect(
        (await request('POST', path, { ...message, id: `${marker}-current` }, true)).status,
      ).toBe(403)
      expect((await accept('privacy', LEGAL_PRIVACY_VERSION)).status).toBe(200)
      expect(
        (await request('POST', path, { ...message, id: `${marker}-current` }, true)).status,
      ).toBe(201)
      expect((await request('DELETE', '/auth/sessions/current')).status).toBe(204)
      expect((await request('GET', '/auth/me')).status).toBe(401)
    })
  }
})

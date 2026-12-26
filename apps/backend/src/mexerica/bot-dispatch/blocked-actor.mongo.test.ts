// A blocked account named by its GitHub or Linear identity, against a real MongoDB with made-up
// people: refused when the comment arrives and again when queued work runs. Nobody else changes.
import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb, db } from '@/lib/db'
import { useByosGithub } from '@/lib/test/doubles/byos-github'
import { useGithubHttp } from '@/lib/test/doubles/github-http'
import { teamByosBindings } from '@/models'
import { personalCredentials } from '@/models/personal-credentials'

import { blockAccount, unblockAccount } from '../account-block'

import { resolveVerifiedActorUserId } from './auth'
import { dispatchGithubBotWebhook } from './github-dispatch'
import { dispatchLinearBotWebhook } from './linear-dispatch'
import { revalidateResourceTurnActor } from './resource-guard'
import { revalidateBotDispatchJob } from './turn-executor'

import type { AgentConversation } from '@/lib/agent/db'
import type { SessionResource } from '@/lib/agent/session-resources'
import type { BotDispatchTurnJob } from '@/lib/agent/thread-queue'

// GitHub itself: everyone may push.
useByosGithub({
  getInstallationToken: () => Promise.resolve({ token: 'unused', expiresAt: new Date(0) }),
})
useGithubHttp({ githubFetch: () => Promise.resolve(Response.json({ permission: 'write' })) })

const tag = randomBytes(5).toString('hex')
const [ana, bruno, team, binding] = [new ObjectId(), new ObjectId(), new ObjectId(), new ObjectId()]
const [anaId, brunoId, teamId] = [ana, bruno, team].map((id) => id.toHexString()) as [
  string,
  string,
  string,
]
const at = new Date('2026-01-01T00:00:00Z')
const users = () => db().collection<Record<string, unknown>>('users')
const teams = () => db().collection<Record<string, unknown>>('teams')
// GitHub numbers its people.
const githubBase = 1_000_000 + (parseInt(tag, 16) % 1_000_000_000)
const githubNumber = (name: string) => githubBase + ['ana', 'bruno', 'shared'].indexOf(name)
const github = (name: string) => String(githubNumber(name))
const linear = (name: string) => `lin-${name}-${tag}`
const org = `org-${tag}`

// Bruno's Bot, which Ana may also dispatch, and the conversation it works in.
const bot = {
  sessionId: `bot-${tag}`,
  userId: brunoId,
  teamId,
  title: 'QA',
  avatar: '05-rembrandt',
  participantIds: [anaId],
  firstMessage: '',
  messageCount: 0,
  createdAt: at,
  lastActiveAt: at,
} as unknown as AgentConversation
const resource = {
  id: 'r1',
  key: 'github/77/900/56',
  provider: 'github',
  integrationId: '77',
  resourceId: '900/56',
  repository: 'acme/app',
  number: 56,
} as unknown as SessionResource
const work = { ...bot, sessionId: `work-${tag}`, linkedResources: [resource] }

const identify = (name: string, userId: string) =>
  personalCredentials().insertMany(
    [
      { provider: 'github', providerUserId: github(name) },
      { provider: 'linear', providerUserId: linear(name), workspaceId: org },
    ].map((row) => ({ ...row, _id: new ObjectId(), userId, login: name })) as never,
  )

async function clean() {
  await users().deleteMany({ _id: { $in: [ana, bruno] } })
  await teams().deleteMany({ _id: team })
  await teamByosBindings().deleteMany({ _id: team })
  await personalCredentials().deleteMany({ userId: { $in: [anaId, brunoId] } })
}

describe.skipIf(!process.env.TEST_MONGODB_URI)(
  'a blocked account behind an outside identity',
  () => {
    beforeAll(connectDb)
    beforeEach(async () => {
      await clean()
      await users().insertMany(
        [ana, bruno].map((_id, index) => ({
          _id,
          email: `d${index}.${tag}@example.test`,
          name: `P${index}`,
          username: `d${index}-${tag}`,
          avatarURL: '',
          createdAt: at,
          updatedAt: at,
        })),
      )
      await teams().insertOne({
        _id: team,
        name: 'Loja',
        createdAt: at,
        updatedAt: at,
        ownerID: bruno,
        members: [
          { userId: ana, role: 'EDITOR' },
          { userId: bruno, role: 'ADMINISTRATOR' },
        ],
      })
      await identify('ana', anaId)
      await identify('bruno', brunoId)
    })
    afterAll(async () => {
      await clean()
      await closeDb()
    })

    const actor = (name: string) =>
      resolveVerifiedActorUserId({ provider: 'github', providerUserId: github(name), teamId })

    test('is nobody while it lasts, and itself again afterwards', async () => {
      expect([await actor('ana'), await actor('bruno')]).toEqual([anaId, brunoId])
      await blockAccount(anaId)
      expect([await actor('ana'), await actor('bruno')]).toEqual([null, brunoId])
      await unblockAccount(anaId)
      expect(await actor('ana')).toBe(anaId)
    })

    test('an identity two people share stays ambiguous when one of them is blocked', async () => {
      await identify('shared', anaId)
      await identify('shared', brunoId)
      expect(await actor('shared')).toBeNull()
      await blockAccount(anaId)
      expect(await actor('shared')).toBeNull()
    })

    /** Who reached the Bot by commenting: the entry resolves them, everything outside is a double. */
    async function comment(name: string) {
      const reached: (string | null)[] = []
      const turnDeps = {
        findAcceptedDelivery: () => Promise.resolve(null),
        findAdmittedDelivery: () => Promise.resolve(null),
        checkCredentialAllowed: (_bot: unknown, _resource: unknown, userId: string) => {
          reached.push(userId)

          return Promise.resolve(false)
        },
      } as never
      const listTeamBots = () => Promise.resolve([bot])
      const body = '@mexerica qa please look'

      await dispatchGithubBotWebhook(
        'issue_comment',
        {
          action: 'created',
          installation: { id: 77 },
          repository: { id: 900, full_name: 'acme/app' },
          sender: { id: githubNumber(name), login: name, type: 'User' },
          issue: {
            number: 56,
            title: 'PR',
            state: 'open',
            html_url: 'https://github.com/acme/app/pull/56',
            pull_request: {},
          },
          comment: { id: 1, body },
        },
        `delivery-${name}`,
        {
          appSlug: 'mexerica',
          findTeamsForInstallation: () => Promise.resolve([teamId]),
          checkWritePermission: () => Promise.resolve('allowed'),
          isOwnComment: () => Promise.resolve(false),
          listTeamBots,
          findBotResourceSessionIds: () => Promise.resolve([]),
          turnDeps,
        },
      )
      const viaGithub = reached.splice(0)

      await dispatchLinearBotWebhook(
        {
          type: 'Comment',
          action: 'create',
          organizationId: org,
          webhookTimestamp: Date.now(),
          actor: { id: linear(name), name, type: 'user' },
          data: {
            id: '8f31d81c-97c3-4781-9f36-6d2f8484f011',
            body,
            userId: linear(name),
            issue: {
              id: '2c0899b2-0284-45ed-9bc8-bd3a1ecf4882',
              identifier: 'A-1',
              title: 'Issue',
              url: 'https://linear.app/acme/issue/A-1',
              teamId: 't',
            },
          },
        },
        `delivery-lin-${name}`,
        {
          findTeamsByOrganization: () =>
            Promise.resolve([
              { teamId: team, binding: { id: binding, workspaceId: org } as never },
            ]),
          isOwnComment: () => Promise.resolve(false),
          listTeamBots,
          fetchIssueSnapshot: () => Promise.resolve(null),
          turnDeps,
        },
      )

      return { viaGithub, viaLinear: reached }
    }

    test('a comment of theirs reaches no Bot; a teammate’s still does', async () => {
      expect(await comment('ana')).toEqual({ viaGithub: [anaId], viaLinear: [anaId] })
      await blockAccount(anaId)
      expect(await comment('ana')).toEqual({ viaGithub: [], viaLinear: [] })
      expect(await comment('bruno')).toEqual({ viaGithub: [brunoId], viaLinear: [brunoId] })
    })

    test('work already queued for them is refused when its turn comes', async () => {
      const job = (provider: 'github' | 'linear', name: string, userId: string) => {
        const linked =
          provider === 'github'
            ? resource
            : ({
                ...resource,
                provider,
                key: 'linear/1',
                integrationId: binding.toHexString(),
              } as unknown as SessionResource)

        return revalidateBotDispatchJob(
          { ...work, linkedResources: [linked] },
          {
            sessionId: work.sessionId,
            userId: brunoId,
            teamId,
            provider,
            botSessionId: bot.sessionId,
            verifiedActorUserId: userId,
            externalActor:
              provider === 'github'
                ? {
                    provider,
                    providerUserId: github(name),
                    login: name,
                    installationId: 77,
                    repository: 'acme/app',
                  }
                : { provider, providerUserId: linear(name), organizationId: org },
            resourceScope: { key: linked.key, provider, integrationId: linked.integrationId },
          } as BotDispatchTurnJob,
          {
            getMembership: () => Promise.resolve({ role: 'EDITOR' } as never),
            resolveBotAncestor: () => Promise.resolve(bot),
            checkCredentialAllowed: () => Promise.resolve(true),
            resolveVerifiedActor: resolveVerifiedActorUserId,
            checkGithubWrite: () => Promise.resolve('allowed'),
            findLinearTeams: () =>
              Promise.resolve([{ teamId: team, binding: { id: binding } as never }]),
          } as never,
        )
      }
      const all = () =>
        Promise.all([
          job('github', 'ana', anaId),
          job('linear', 'ana', anaId),
          job('github', 'bruno', brunoId),
          job('linear', 'bruno', brunoId),
        ])

      expect(await all()).toEqual([true, true, true, true])
      await blockAccount(anaId)
      expect(await all()).toEqual([false, false, true, true])
    })

    test('a queued wake that never recorded its sender’s id is refused too', async () => {
      await teamByosBindings().insertOne({
        _id: team,
        githubInstallations: [{ installationId: 77 }],
      } as never)
      const wake = (actorUserId: string) =>
        revalidateResourceTurnActor(
          {
            ...bot,
            credentialAccess: { githubInstallationIds: ['77'] },
          } as unknown as AgentConversation,
          resource,
          {
            sessionId: bot.sessionId,
            resourceId: resource.id,
            messageId: 'm1',
            summary: 'GitHub pull_request.synchronize.',
            deliveryId: 'd1',
            actorUserId,
            githubActorLogin: 'someone',
            repoFullName: 'acme/app',
            installationId: 77,
            botSessionId: bot.sessionId,
          },
        )

      expect([await wake(anaId), await wake(brunoId)]).toEqual([true, true])
      await blockAccount(anaId)
      expect([await wake(anaId), await wake(brunoId)]).toEqual([false, true])
    })
  },
)

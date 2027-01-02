// What the Slack suites share: a team on MongoDB, the simulated Slack, a clock that only moves
// forward, and signed deliveries through the real route.
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'

import { completeSignIn, finishCallback, startSignIn } from '../flow'
import { inboxOf } from '../list'
import { registerInboxProvider } from '../providers'
import { createPersonalInboxRoutes } from '../routes'
import { inboxReplies, repliesReady } from '../reply-store'
import { inboxAccounts, inboxMarks, inboxPending, ready } from '../store'

import { fakeSlack, signed } from './fake-slack.fixture'
import { paceReady, slackPace } from './pace'
import { slackInboxProvider } from './provider'
import { recoveryReady, slackRecovery } from './recovery-store'
import { slackReady, slackThreads } from './store'
import { slackSweeps, sweepsReady } from './sweep-store'

import type { Owner } from '../store'

export const teamA = new ObjectId().toHexString()
export const teamB = new ObjectId().toHexString()
export const ana = new ObjectId().toHexString()
export const bia = new ObjectId().toHexString()
export const initiator = 'i'.repeat(43)
export const who = (userId: string, teamId = teamA): Owner => ({ teamId, userId, membership: 0 })
export const ENV = {
  SLACK_INBOX_CLIENT_ID: 'inbox-client',
  SLACK_INBOX_CLIENT_SECRET: 'inbox-secret',
  SLACK_INBOX_SIGNING_SECRET: 'inbox-signing-secret',
}

/** `environment` is where the suite puts the Slack variables. */
export function slackSuite(environment: Record<string, string | undefined>) {
  const saved = { calendar: config.mexericaGoogleCalendar, url: config.agent.publicBackendUrl }
  const env = { ...environment }
  const testUri = environment.TEST_MONGODB_URI
  let unregister = () => {}

  const suite = {
    slack: fakeSlack(),
    clock: Date.now(),
    deps: () => ({ fetch: suite.slack.fetch, now: () => suite.clock }),
    /** A new ts at the suite's clock, later than every one before it. */
    nextTs: () => {
      suite.clock += 1

      return `${Math.floor(suite.clock / 1000)}.${String(suite.clock % 1000).padStart(3, '0')}000`
    },

    async open() {
      if (config.mongoUri !== testUri || !/^nuphos_test(?:_|$)/u.test(config.mongoDb))
        throw new Error('Use an isolated nuphos_test database')
      await connectDb()
      Object.assign(environment, ENV, { MEXERICA_PERSONAL_INBOX: 'everyone' })
      config.mexericaGoogleCalendar = {
        ...saved.calendar,
        encryptionKey: 'b'.repeat(64),
        encryptionKeyPrevious: undefined,
        encryptionKeyId: 'k1',
      }
      config.agent.publicBackendUrl = 'https://api.example.test'
      await Promise.all([
        ready(),
        slackReady(),
        recoveryReady(),
        repliesReady(),
        sweepsReady(),
        paceReady(),
      ])
    },

    async close() {
      unregister()
      for (const name of [...Object.keys(ENV), 'MEXERICA_PERSONAL_INBOX']) {
        if (env[name] === undefined) delete environment[name]
        else environment[name] = env[name]
      }
      config.mexericaGoogleCalendar = saved.calendar
      config.agent.publicBackendUrl = saved.url
      await closeDb()
    },

    async reset() {
      for (const each of [
        inboxAccounts(),
        inboxPending(),
        inboxMarks(),
        slackThreads(),
        slackRecovery(),
        inboxReplies(),
        slackSweeps(),
        slackPace(),
      ])
        await each.deleteMany({} as never)
      unregister()
      unregister = registerInboxProvider(slackInboxProvider)
      suite.slack = fakeSlack(() => suite.clock)
      suite.slack.channels.set('C1', { name: 'entregas' })
      // Never behind the real clock: MongoDB expires rows by it.
      suite.clock = Math.max(suite.clock, Date.now())
      await seedTeam(teamA, [ana, bia])
      await seedTeam(teamB, [ana])
    },

    /** `code` is the workspace and the Slack user that approve. */
    connect: async (owner: Owner, code: string) => {
      const { teamId, userId } = owner
      const started = await startSignIn(
        { teamId, userId, source: 'slack', initiator },
        suite.deps(),
      )
      const state = new URL(started.authorizeUrl).searchParams.get('state')!
      const back = await finishCallback({ state, code }, suite.deps())

      if ('error' in back) throw new Error(back.error)

      return (await completeSignIn({ teamId, userId, initiator, ...back }, suite.deps())).accountId
    },

    deliver: async (body: unknown, headers?: Record<string, string>) => {
      const raw = typeof body === 'string' ? body : JSON.stringify(body)
      const work: Promise<void>[] = []
      const app = createPersonalInboxRoutes({
        ...suite.deps(),
        onWork: (each) => {
          work.push(each)
        },
      })
      const response = await new Hono()
        .route('/', app.callback)
        .onError(errorHandler)
        .request('/slack/events', { method: 'POST', headers: headers ?? signed(raw), body: raw })

      await Promise.all(work)

      return response
    },

    envelope: (event: object, extra: object = {}) => ({
      type: 'event_callback',
      team_id: 'T1',
      event_id: `Ev${new ObjectId().toHexString()}`,
      event_time: Math.floor(suite.clock / 1000),
      event,
      ...extra,
    }),

    message: (text: string, over: object = {}, extra: object = {}) =>
      suite.envelope(
        {
          type: 'message',
          channel_type: 'channel',
          channel: 'C1',
          user: 'UOTHER',
          text,
          ts: suite.nextTs(),
          ...over,
        },
        extra,
      ),

    say: async (text: string, over: object = {}, extra: object = {}) => {
      const sent = suite.message(text, over, extra)

      await suite.deliver(sent)

      return sent.event as { ts: string; thread_ts?: string }
    },

    inbox: (owner: Owner) => inboxOf(owner, suite.deps()),
    items: async (owner: Owner) => (await suite.inbox(owner)).items,
  }

  return suite
}

async function seedTeam(teamId: string, members: string[]) {
  await teams().deleteOne({ _id: new ObjectId(teamId) })
  await teams().insertOne({
    _id: new ObjectId(teamId),
    name: 'Equipe Exemplo',
    avatarUrl: '',
    ownerID: new ObjectId(),
    contactEmails: [],
    members: members.map((userId, at) => ({
      userId: new ObjectId(userId),
      role: 'MEMBER',
      joinedAt: new Date(at),
    })),
    createdAt: new Date(),
    updatedAt: new Date(),
  } as never)
}

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'

import { PERSONAL_INBOX_TEAM_DATA } from '../../team-data/personal-inbox-data'
import { disconnect } from '../accounts'
import { removePersonalInboxOnDeparture } from '../departures'
import { completeSignIn, finishCallback, startSignIn } from '../flow'
import { followLink, setFollow } from '../follow'
import { contextOf, inboxOf } from '../list'
import { setMark } from '../marks'
import { registerInboxProvider } from '../providers'
import { createPersonalInboxRoutes } from '../routes'
import { inboxAccounts, inboxMarks, inboxPending, ready } from '../store'

import { handleSlackDelivery } from './events'
import { dropExcerpts } from './excerpts'
import { fakeSlack, signed } from './fake-slack.fixture'
import { slackInboxProvider } from './provider'
import { slackReady, slackThreads } from './store'
import { versionOf } from './text'

import type { Owner } from '../store'
import type { InboxFetch } from '../types'

const testUri = process.env.TEST_MONGODB_URI
const teamA = new ObjectId().toHexString()
const teamB = new ObjectId().toHexString()
const ana = new ObjectId().toHexString()
const bia = new ObjectId().toHexString()
const initiator = 'i'.repeat(43)
const who = (userId: string, teamId = teamA): Owner => ({ teamId, userId, membership: 0 })
const saved = { calendar: config.mexericaGoogleCalendar, url: config.agent.publicBackendUrl }
const ENV = {
  SLACK_INBOX_CLIENT_ID: 'inbox-client',
  SLACK_INBOX_CLIENT_SECRET: 'inbox-secret',
  SLACK_INBOX_SIGNING_SECRET: 'inbox-signing-secret',
}

let slack: ReturnType<typeof fakeSlack>
let unregister = () => {}
let clock = 0

const deps = () => ({ fetch: slack.fetch })
/** A new ts, later than every one before it. */
const nextTs = () => `${Math.floor(Date.now() / 1000) + ++clock}.000100`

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

/** `code` is the workspace and the Slack user that approve. */
async function connect(owner: Owner, code: string) {
  const { teamId, userId } = owner
  const started = await startSignIn({ teamId, userId, source: 'slack', initiator }, deps())
  const state = new URL(started.authorizeUrl).searchParams.get('state')!
  const back = await finishCallback({ state, code }, deps())

  if ('error' in back) throw new Error(back.error)

  return (await completeSignIn({ teamId, userId, initiator, ...back }, deps())).accountId
}

async function deliver(body: unknown, headers?: Record<string, string>) {
  const raw = typeof body === 'string' ? body : JSON.stringify(body)
  const work: Promise<void>[] = []
  const app = createPersonalInboxRoutes({ ...deps(), onWork: (each) => work.push(each) })
  const response = await new Hono()
    .route('/', app.callback)
    .onError(errorHandler)
    .request('/slack/events', {
      method: 'POST',
      headers: headers ?? signed(raw),
      body: raw,
    })

  await Promise.all(work)

  return response
}

let events = 0
const envelope = (event: object, extra: object = {}) => ({
  type: 'event_callback',
  team_id: 'T1',
  event_id: `Ev${++events}`,
  event_time: Math.floor(Date.now() / 1000),
  event,
  ...extra,
})
const message = (text: string, over: object = {}, extra: object = {}) => {
  const ts = nextTs()

  return envelope(
    {
      type: 'message',
      channel_type: 'channel',
      channel: 'C1',
      user: 'UOTHER',
      text,
      ts,
      ...over,
    },
    extra,
  )
}
const say = async (text: string, over: object = {}, extra: object = {}) => {
  const sent = message(text, over, extra)

  await deliver(sent)

  return sent.event as { ts: string; thread_ts?: string }
}

const inbox = (owner: Owner) => inboxOf(owner, deps())
const items = async (owner: Owner) => (await inbox(owner)).items

describe.skipIf(!testUri)('personal Inbox: Slack', () => {
  const env = { ...process.env }

  beforeAll(async () => {
    if (config.mongoUri !== testUri || !/^nuphos_test(?:_|$)/u.test(config.mongoDb))
      throw new Error('Use an isolated nuphos_test database')
    await connectDb()
    Object.assign(process.env, ENV)
    config.mexericaGoogleCalendar = {
      ...saved.calendar,
      encryptionKey: 'b'.repeat(64),
      encryptionKeyPrevious: undefined,
      encryptionKeyId: 'k1',
    }
    config.agent.publicBackendUrl = 'https://api.example.test'
    await ready()
    await slackReady()
  })
  afterAll(async () => {
    unregister()
    for (const name of Object.keys(ENV)) {
      if (env[name] === undefined) delete process.env[name]
      else process.env[name] = env[name]
    }
    config.mexericaGoogleCalendar = saved.calendar
    config.agent.publicBackendUrl = saved.url
    await closeDb()
  })
  beforeEach(async () => {
    for (const each of [inboxAccounts(), inboxPending(), inboxMarks(), slackThreads()])
      await each.deleteMany({} as never)
    unregister()
    unregister = registerInboxProvider(slackInboxProvider)
    slack = fakeSlack()
    slack.channels.set('C1', { name: 'entregas' })
    await seedTeam(teamA, [ana, bia])
    await seedTeam(teamB, [ana])
  })

  test('the sign-in asks for three user scopes and no bot', async () => {
    const started = await startSignIn({ teamId: teamA, userId: ana, source: 'slack', initiator })
    const url = new URL(started.authorizeUrl)

    expect(url.origin + url.pathname).toBe('https://slack.com/oauth/v2/authorize')
    expect(url.searchParams.get('user_scope')).toBe('channels:history,channels:read,users:read')
    expect(url.searchParams.has('scope')).toBe(false)
    expect(url.searchParams.get('client_id')).toBe('inbox-client')
  })

  test('without the three variables Slack is not offered and takes no delivery', async () => {
    for (const name of Object.keys(ENV)) {
      delete process.env[name]
      expect((await inbox(who(ana))).sources[0]).toMatchObject({ available: false })
      expect((await deliver(message('<@UANA>'))).status).toBe(404)
      process.env[name] = ENV[name as keyof typeof ENV]
    }
    expect((await inbox(who(ana))).sources[0]).toEqual({
      source: 'slack',
      available: true,
      canReply: false,
      followsLinks: true,
    })
  })

  test('a mention makes a row with the excerpt, and only ids are stored', async () => {
    const accountId = await connect(who(ana), 'T1:UANA')
    const sent = await say('<@UANA> the oven arrives at &lt;14h&gt; <!here>')
    const [item] = await items(who(ana))

    expect(item).toMatchObject({
      key: `${accountId}:C1:${sent.ts}`,
      reasons: ['mention'],
      title: '@uana the oven arrives at <14h> @here',
      place: '#entregas',
      person: 'Person UOTHER',
      version: versionOf(sent.ts),
      following: false,
      url: `https://example.slack.com/archives/C1/p${sent.ts.replace('.', '')}`,
    })
    const stored = JSON.stringify(await slackThreads().find().toArray())

    for (const content of ['oven', 'entregas', 'Person']) expect(stored).not.toContain(content)
    dropExcerpts()
    expect((await items(who(ana)))[0]).toMatchObject({
      title: '#entregas',
      place: '',
      person: 'Person UOTHER',
    })
  })

  test('the version keeps every digit of the ts', () => {
    expect(versionOf('1798732800.000001')).toBe(1_798_732_800_000_001)
    expect(versionOf('1798732800.000002')).toBe(1_798_732_800_000_002)
    expect(Number.isSafeInteger(versionOf('8999999999.999999'))).toBe(true)
  })

  test('two workspaces: the same user id in each gets only its own', async () => {
    const one = await connect(who(ana), 'T1:UANA')
    const two = await connect(who(ana), 'T2:UANA')

    await say('<@UANA> in the first')
    expect((await items(who(ana))).map((item) => item.accountId)).toEqual([one])
    await say('<@UANA> in the second', {}, { team_id: 'T2' })
    expect((await items(who(ana))).map((item) => item.accountId)).toEqual([two, one])
    expect((await inbox(who(ana))).accounts).toHaveLength(2)
  })

  test('two owners: one delivery finds every account it names, and neither sees the other', async () => {
    const anaId = await connect(who(ana), 'T1:UANA')
    const biaId = await connect(who(bia), 'T1:UBIA')

    await say('<@UANA> and <@UBIA>, the flour')
    expect((await items(who(ana))).map((item) => item.accountId)).toEqual([anaId])
    expect((await items(who(bia))).map((item) => item.accountId)).toEqual([biaId])
    await say('<@UBIA> only')
    expect(await items(who(ana))).toHaveLength(1)
    expect(await items(who(bia))).toHaveLength(2)
    const key = (await items(who(bia)))[0]!.key

    await expect(contextOf(who(ana), biaId, key, deps())).rejects.toMatchObject({ status: 404 })
    await expect(
      setFollow(who(ana), { accountId: biaId, key, following: true }),
    ).rejects.toMatchObject({ status: 404 })
  })

  test('Slack Connect: another workspace counts only when the shared channel says so', async () => {
    await connect(who(ana), 'T2:UANA')
    await connect(who(bia), 'T3:UANA')
    slack.channels.set('C1', { name: 'com-a-padaria', sharedTeamIds: ['T1', 'T2'] })
    await say('<@UANA> from the host workspace')
    expect(await items(who(ana))).toEqual([])
    await say('<@UANA> from the host workspace', {}, { is_ext_shared_channel: true })
    expect(await items(who(ana))).toHaveLength(1)
    // Same user id, a workspace the channel is not shared with.
    expect(await items(who(bia))).toEqual([])
    expect(await slackThreads().countDocuments()).toBe(1)
  })

  test('private channel: groups, direct messages and private channels leave nothing', async () => {
    await connect(who(ana), 'T1:UANA')
    for (const channel_type of ['group', 'im', 'mpim']) await say('<@UANA>', { channel_type })
    for (const subtype of ['message_changed', 'message_deleted', 'channel_join'])
      await say('<@UANA>', { subtype })
    expect(await slackThreads().countDocuments()).toBe(0)
    await say('<@UANA> before it was closed')
    const [item] = await items(who(ana))

    slack.channels.set('C1', { name: 'entregas', private: true })
    const later = { ...deps(), now: () => Date.now() + 3 * 60_000 }

    expect((await inboxOf(who(ana), later)).items).toEqual([])
    await expect(contextOf(who(ana), item!.accountId, item!.key, later)).rejects.toMatchObject({
      status: 404,
    })
    expect(slack.count('conversations.replies')).toBe(0)
  })

  test('a guest without access to the channel sees nothing of it', async () => {
    const accountId = await connect(who(ana), 'T1:UANA')

    slack.channels.set('C1', { name: 'so-da-equipe', only: ['UOTHER'] })
    const sent = await say('<@UANA> you cannot see this')
    const listed = await inbox(who(ana))

    expect(listed.items).toEqual([])
    expect(listed.accounts[0]).toMatchObject({ coverage: 'complete' })
    await expect(
      contextOf(who(ana), accountId, `${accountId}:C1:${sent.ts}`, deps()),
    ).rejects.toMatchObject({ status: 404 })
  })

  test('a network error is not taken for no access', async () => {
    await connect(who(ana), 'T1:UANA')
    await say('<@UANA> hello')
    slack.failing.set('conversations.info', 'network')
    expect((await inbox(who(ana))).accounts[0]).toMatchObject({
      coverage: 'unavailable',
      reason: 'unreachable',
    })
    slack.failing.clear()
    expect(await items(who(ana))).toHaveLength(1)
  })

  test('account swapped: signing in as another Slack user does not take over the rows', async () => {
    const first = await connect(who(ana), 'T1:UANA')

    await say('<@UANA> for the first account')
    await disconnect(who(ana), first, deps())
    expect(await slackThreads().countDocuments()).toBe(0)
    const second = await connect(who(ana), 'T1:UWORK')

    await say('<@UANA> for an account that is gone')
    expect(await items(who(ana))).toEqual([])
    await say('<@UWORK> for the new one')
    expect((await items(who(ana))).map((item) => item.accountId)).toEqual([second])
  })

  test('revocation: tokens_revoked puts only the named account into reconnect', async () => {
    await connect(who(ana), 'T1:UANA')
    await connect(who(bia), 'T1:UBIA')
    const revoked = { type: 'tokens_revoked', tokens: { oauth: ['UANA'], bot: [] } }

    await deliver(envelope(revoked, { event_time: Math.floor(Date.now() / 1000) - 3600 }))
    expect((await inbox(who(ana))).accounts[0]).toMatchObject({ status: 'active' })
    await deliver(envelope(revoked, { team_id: 'T2' }))
    expect((await inbox(who(ana))).accounts[0]).toMatchObject({ status: 'active' })
    await deliver(envelope(revoked))
    expect((await inbox(who(ana))).accounts[0]).toMatchObject({ status: 'reconnect' })
    expect((await inbox(who(bia))).accounts[0]).toMatchObject({ status: 'active' })
    expect((await inboxAccounts().findOne({ userId: ana }))!.grant).toBeUndefined()
  })

  test('revocation: app_uninstalled, or a refused token, asks to reconnect', async () => {
    await connect(who(ana), 'T1:UANA')
    await connect(who(bia), 'T1:UBIA')
    await deliver(envelope({ type: 'app_uninstalled' }))
    for (const userId of [ana, bia])
      expect((await inbox(who(userId))).accounts[0]).toMatchObject({ status: 'reconnect' })
    await connect(who(ana), 'T1:UANA')
    await say('<@UANA> hello')
    slack.tokens.clear()
    expect((await inbox(who(ana))).accounts[0]).toMatchObject({ status: 'reconnect' })
  })

  test('disconnect revokes the token and removes the threads', async () => {
    const accountId = await connect(who(ana), 'T1:UANA')

    await say('<@UANA> hello')
    expect(await disconnect(who(ana), accountId, deps())).toEqual({ revoked: true })
    expect(slack.count('auth.revoke')).toBe(1)
    expect(await slackThreads().countDocuments()).toBe(0)
  })

  test('same thread, new message: the row comes back, and follow is asked for', async () => {
    const accountId = await connect(who(ana), 'T1:UANA')
    const root = await say('<@UANA> who takes Saturday?')
    const key = `${accountId}:C1:${root.ts}`
    const thread = { thread_ts: root.ts }

    await setMark(who(ana), { accountId, key, version: versionOf(root.ts)!, action: 'dismiss' })
    // A mention does not follow the thread.
    await say('a reply without a mention', thread)
    expect(await items(who(ana))).toEqual([])
    const again = await say('<@UANA> still open', thread)

    expect(await items(who(ana))).toMatchObject([
      { key, version: versionOf(again.ts), read: false, title: '@uana still open' },
    ])
    await setFollow(who(ana), { accountId, key, following: true })
    const reply = await say('I can', thread)

    expect((await items(who(ana)))[0]).toMatchObject({
      reasons: ['mention', 'following'],
      following: true,
      version: versionOf(reply.ts),
      title: 'I can',
    })
    await say('my own answer <@UANA>', { ...thread, user: 'UANA' })
    await say('a bot without a mention', { ...thread, subtype: 'bot_message', user: undefined })
    expect((await items(who(ana)))[0]).toMatchObject({ version: versionOf(reply.ts) })
    const bot = await say('<@UANA> bot', { ...thread, subtype: 'bot_message', user: undefined })

    expect((await items(who(ana)))[0]).toMatchObject({ version: versionOf(bot.ts) })
    await setFollow(who(ana), { accountId, key, following: false })
    await say('after unfollowing', thread)
    expect((await items(who(ana)))[0]).toMatchObject({
      reasons: ['mention'],
      following: false,
      version: versionOf(bot.ts),
    })
    expect(await items(who(ana))).toHaveLength(1)
  })

  test('a repeated delivery changes nothing, and a late one does not go back', async () => {
    await connect(who(ana), 'T1:UANA')
    const first = message('<@UANA> once')
    const root = (first.event as { ts: string }).ts
    const second = message('<@UANA> later', { thread_ts: root })

    await deliver(second)
    await deliver(first)
    const [item] = await items(who(ana))

    expect(item).toMatchObject({ version: versionOf((second.event as { ts: string }).ts) })
    expect(item!.title).toBe('@uana later')
    const calls = slack.calls.length

    await deliver(second)
    // The same channel and ts under another event id.
    await deliver({ ...second, event_id: 'EvAgain' })
    expect(slack.calls).toHaveLength(calls)
    expect(await items(who(ana))).toMatchObject([{ version: item!.version }])
    expect(await slackThreads().countDocuments()).toBe(1)
  })

  test('a mention of @channel or @here is not a mention of the person', async () => {
    await connect(who(ana), 'T1:UANA')
    await say('<!channel> the oven is off')
    await say('<!here> anyone?')
    await say('a bot says nothing', { subtype: 'bot_message', user: undefined })
    expect(await slackThreads().countDocuments()).toBe(0)
  })

  test('wrong signature, old delivery and oversized body are refused', async () => {
    await connect(who(ana), 'T1:UANA')
    const raw = JSON.stringify(message('<@UANA> forged'))

    for (const headers of [
      signed(raw, { secret: 'the-agents-app-secret' }),
      signed(raw, { at: Date.now() - 6 * 60_000 }),
      signed(`${raw} `),
      { 'content-type': 'application/json' },
    ]) {
      expect((await deliver(raw, headers)).status).toBe(401)
    }
    expect((await deliver('x'.repeat(300 * 1024))).status).toBe(413)
    expect(await slackThreads().countDocuments()).toBe(0)
  })

  test('url_verification is answered once the signature checks out', async () => {
    const response = await deliver({ type: 'url_verification', challenge: 'abc' })

    expect(response.status).toBe(200)
    expect(await response.text()).toBe('abc')
  })

  test('the delivery is answered before the work is done', async () => {
    await connect(who(ana), 'T2:UANA')
    slack.channels.set('C1', { name: 'shared', sharedTeamIds: ['T1', 'T2'] })
    let release = () => {}
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    const work: Promise<void>[] = []
    const app = createPersonalInboxRoutes({
      fetch: async (url, init) => {
        await held

        return slack.fetch(url, init)
      },
      onWork: (each) => {
        work.push(each)
      },
    })
    const raw = JSON.stringify(message('<@UANA>', {}, { is_ext_shared_channel: true }))
    const response = await app.callback.request('/slack/events', {
      method: 'POST',
      headers: signed(raw),
      body: raw,
    })

    expect(response.status).toBe(200)
    expect(await slackThreads().countDocuments()).toBe(0)
    release()
    await Promise.all(work)
    expect(await slackThreads().countDocuments()).toBe(1)
  })

  test('the conversation is read only on opening, cached, and a 429 is waited out', async () => {
    const accountId = await connect(who(ana), 'T1:UANA')
    const root = await say('<@UANA> look')
    const key = `${accountId}:C1:${root.ts}`

    slack.threads.set(`C1:${root.ts}`, [{ ts: root.ts, user: 'UOTHER', text: '<@UANA> look' }])
    await inbox(who(ana))
    expect(slack.count('conversations.replies')).toBe(0)
    slack.failing.set('conversations.replies', '429')
    await expect(contextOf(who(ana), accountId, key, deps())).rejects.toMatchObject({
      status: 429,
    })
    slack.failing.clear()
    await expect(contextOf(who(ana), accountId, key, deps())).rejects.toMatchObject({
      status: 429,
    })
    expect(slack.count('conversations.replies')).toBe(1)
    const later = { ...deps(), now: () => Date.now() + 31_000 }
    const context = await contextOf(who(ana), accountId, key, later)

    expect(context).toMatchObject({
      partial: false,
      entries: [{ person: 'Person UOTHER', text: '@uana look' }],
    })
    await contextOf(who(ana), accountId, key, later)
    expect(slack.count('conversations.replies')).toBe(2)
  })

  const longThread = async (accountId: string) => {
    const root = nextTs()

    for (let n = 1; n < 30; n++) nextTs()
    const sent = await say('<@UANA> here, at the end', { thread_ts: root })
    const replies = Array.from({ length: 39 }, (_, n) => {
      const ts = `${root.split('.')[0]!}.${String(1000 + n * 10).padStart(6, '0')}`

      return { ts, thread_ts: root, user: 'UOTHER', text: `reply ${n}` }
    })

    replies[38] = { ...replies[38]!, ts: sent.ts, text: '<@UANA> here, at the end' }
    slack.threads.set(`C1:${root}`, [{ ts: root, user: 'UOTHER', text: 'root' }, ...replies])

    return { key: `${accountId}:C1:${root}`, sent }
  }

  test('long thread: the message that brought the row shows, from memory', async () => {
    const accountId = await connect(who(ana), 'T1:UANA')
    const { key, sent } = await longThread(accountId)
    const context = await contextOf(who(ana), accountId, key, deps())

    expect(context.partial).toBe(true)
    expect(context.entries).toHaveLength(16)
    expect(context.entries.at(-1)).toMatchObject({ id: sent.ts, text: '@uana here, at the end' })
    expect(slack.count('conversations.replies')).toBe(1)
  })

  test('long thread after a restart: a second page starts at that message', async () => {
    const accountId = await connect(who(ana), 'T1:UANA')
    const { key, sent } = await longThread(accountId)

    dropExcerpts()
    const context = await contextOf(who(ana), accountId, key, deps())

    expect(context.entries.at(-1)).toMatchObject({ id: sent.ts })
    expect(context.entries).toHaveLength(16)
    expect(slack.count('conversations.replies')).toBe(2)
  })

  test('long thread: a 429 on the second page shows the first, as partial', async () => {
    const accountId = await connect(who(ana), 'T1:UANA')
    const { key } = await longThread(accountId)
    let replies = 0
    const limited = {
      fetch: async (url: string, init: RequestInit) =>
        url.endsWith('conversations.replies') && ++replies === 2
          ? new Response('{}', { status: 429, headers: { 'retry-after': '60' } })
          : slack.fetch(url, init),
    }

    dropExcerpts()
    const context = await contextOf(who(ana), accountId, key, limited)

    expect(context).toMatchObject({ partial: true })
    expect(context.entries).toHaveLength(15)
  })

  const linkTo = (ts: string, { host = 't1', channel = 'C1', thread = '' } = {}) =>
    `https://${host}.slack.com/archives/${channel}/p${ts.replace('.', '')}` +
    (thread ? `?thread_ts=${thread}&cid=${channel}` : '')
  const paste = (owner: Owner, accountId: string, link: string) =>
    followLink(owner, { accountId, link }, deps())

  test('a pasted link follows a thread that never mentioned the person', async () => {
    const accountId = await connect(who(ana), 'T1:UANA')
    const root = nextTs()
    const reply = nextTs()

    slack.threads.set(`C1:${root}`, [
      { ts: root, user: 'UOTHER', text: 'who opens on Sunday?' },
      { ts: reply, thread_ts: root, user: 'UOTHER', text: 'me' },
    ])
    await paste(who(ana), accountId, linkTo(reply, { thread: root }))
    expect(await items(who(ana))).toMatchObject([
      { key: `${accountId}:C1:${root}`, reasons: ['following'], following: true, read: true },
    ])
    const next = await say('and Monday?', { thread_ts: root })

    expect(await items(who(ana))).toMatchObject([{ version: versionOf(next.ts), read: false }])
    await setFollow(who(ana), { accountId, key: `${accountId}:C1:${root}`, following: false })
    expect(await items(who(ana))).toEqual([])
  })

  test('a pasted link is refused in plain words and makes no row', async () => {
    const accountId = await connect(who(ana), 'T1:UANA')
    const ts = nextTs()

    slack.channels.set('C2', { name: 'fechado', private: true })
    slack.threads.set(`C1:${ts}`, [{ ts, user: 'UOTHER', text: 'here' }])
    const refused = (link: string, code: string) =>
      expect(paste(who(ana), accountId, link)).rejects.toMatchObject({ code })

    await refused(
      'https://example.com/archives/C1/p1798732800000100',
      'personal_inbox_link_invalid',
    )
    await refused('https://t1.slack.com.example.com/archives/C1/p1', 'personal_inbox_link_invalid')
    await refused(linkTo(ts, { channel: 'C2' }), 'personal_inbox_link_private')
    await refused(linkTo(ts, { host: 't2', channel: 'C9' }), 'personal_inbox_link_workspace')
    await refused(linkTo('1798732800.000999'), 'personal_inbox_link_missing')
    await expect(paste(who(bia), accountId, linkTo(ts))).rejects.toMatchObject({ status: 404 })
    expect(await slackThreads().countDocuments()).toBe(0)
    expect((await inbox(who(ana))).sources[0]).toMatchObject({ followsLinks: true })
  })

  test('leaving the team, or deleting the account or the team, removes the threads', async () => {
    await connect(who(ana), 'T1:UANA')
    await connect(who(ana, teamB), 'T1:UANA')
    await connect(who(bia), 'T1:UBIA')
    await say('<@UANA> <@UBIA>')
    expect(await slackThreads().countDocuments()).toBe(3)
    await removePersonalInboxOnDeparture(teamA, ana)
    expect(await slackThreads().distinct('userId', { teamId: teamA })).toEqual([bia])
    const entry = PERSONAL_INBOX_TEAM_DATA.find(
      (each) => each.collection === 'mexerica_inbox_slack_threads',
    )!

    await entry.eraseAccount!(bia)
    expect(await slackThreads().distinct('teamId')).toEqual([teamB])
    await entry.eraseTeam!(teamB)
    expect(await slackThreads().countDocuments()).toBe(0)
  })

  const owner = who(ana)
  const MINUTE = 60_000
  let now = 0

  async function thread() {
    now = Date.now()
    const accountId = await connect(owner, 'T1:UANA')
    const sent = await say('<@UANA> can you look?')

    slack.threads.set(`C1:${sent.ts}`, [{ ts: sent.ts, user: 'UOTHER', text: 'can you look?' }])

    return { accountId, ts: sent.ts, key: (await items(owner))[0]!.key }
  }
  const change = (subtype: string, over: object) =>
    deliver(
      envelope({
        type: 'message',
        subtype,
        channel_type: 'channel',
        channel: 'C1',
        ts: nextTs(),
        ...over,
      }),
    )
  const shareC1 = () => slack.channels.set('C1', { name: 'entregas', sharedTeamIds: ['T1', 'T2'] })

  test('a Slack Connect mention whose channel check fails is kept, and shows once confirmed', async () => {
    await connect(owner, 'T2:UANA')
    shareC1()
    slack.failing.set('conversations.info', '429')
    await say('<@UANA> across companies', {}, { is_ext_shared_channel: true })
    const unsure = await inbox(owner)

    expect(unsure.items).toEqual([])
    expect(unsure.accounts[0]!.coverage).not.toBe('complete')
    slack.failing.clear()
    // Past the wait Slack asked for.
    const read = await inboxOf(owner, { ...deps(), now: () => Date.now() + MINUTE })

    expect(read.items).toHaveLength(1)
    expect(read.accounts[0]!.coverage).toBe('complete')
  })

  test('a mention set aside is dropped when the channel turns out not to reach the account', async () => {
    await connect(owner, 'T2:UANA')
    shareC1()
    slack.failing.set('conversations.info', 'network')
    await say('<@UANA> across companies', {}, { is_ext_shared_channel: true })
    slack.failing.clear()
    slack.channels.set('C1', { name: 'entregas', sharedTeamIds: ['T1', 'T3'] })

    expect(await items(owner)).toEqual([])
    expect(await slackThreads().countDocuments()).toBe(0)
  })

  test('an older mention shows once the fifty newer ones were dismissed', async () => {
    const accountId = await connect(owner, 'T1:UANA')

    for (let n = 0; n < 60; n++) await say(`<@UANA> ${n}`)
    for (const { key, version } of await items(owner))
      await setMark(owner, { accountId, key, version, action: 'dismiss' })
    expect(await items(owner)).toHaveLength(10)
  })

  test('one author is asked about once, however many rows are listed', async () => {
    await connect(owner, 'T1:UANA')
    for (let n = 0; n < 50; n++) await say(`<@UANA> ${n}`)
    const before = slack.count('users.info')

    await items(owner)
    expect(slack.count('users.info') - before).toBeLessThanOrEqual(2)
  })

  test('a message deleted at Slack leaves the list', async () => {
    await connect(owner, 'T1:UANA')
    const { ts } = await say('<@UANA> the password is on the board')

    await change('message_deleted', { deleted_ts: ts })
    expect(await items(owner)).toEqual([])
    expect(await slackThreads().countDocuments()).toBe(0)
  })

  test('deleting one of two mentions falls back to the other; an edit only swaps the excerpt', async () => {
    await connect(owner, 'T1:UANA')
    const first = await say('<@UANA> first')
    const second = await say('<@UANA> second', { thread_ts: first.ts })
    const [before] = await items(owner)

    await change('message_deleted', { deleted_ts: second.ts })
    const [after] = await items(owner)

    expect(after!.version).toBe(versionOf(first.ts)!)
    expect(after!.title).not.toContain('second')
    await change('message_changed', { message: { ts: first.ts, text: '<@UANA> reworded' } })
    const [edited] = await items(owner)

    expect(edited!.version).toBeLessThan(before!.version)
    expect(edited!.version).toBe(after!.version)
  })

  test('an edit swaps the excerpt and is not a new mention', async () => {
    await connect(owner, 'T1:UANA')
    const { ts } = await say('<@UANA> before')

    await change('message_changed', { message: { ts, text: '<@UANA> after <@UBIA>' } })
    const [row] = await items(owner)

    expect(row!.title).toContain('after')
    expect(row!.version).toBe(versionOf(ts)!)
  })

  test('following a thread keeps its open conversation readable at one request a minute', async () => {
    const { accountId, key } = await thread()
    let last = 0
    const limited = {
      now: () => now,
      fetch: (async (url, init) => {
        if (url.endsWith('conversations.replies')) {
          if (now - last < MINUTE)
            return new Response('{}', { status: 429, headers: { 'retry-after': '60' } })
          last = now
        }

        return slack.fetch(url, init)
      }) as InboxFetch,
    }

    await contextOf(owner, accountId, key, limited)
    now += 10_000
    await setFollow(owner, { accountId, key, following: true }, limited)
    await contextOf(owner, accountId, key, limited)
  })

  test('an unfollow during a delivery leaves no row without a reason', async () => {
    const accountId = await connect(owner, 'T2:UANA')

    shareC1()
    const ts = nextTs()
    const row = (await inboxAccounts().findOne())!

    await slackThreads().insertOne({
      accountId,
      teamId: row.teamId,
      userId: row.userId,
      membership: 0,
      channelId: 'C1',
      threadTs: ts,
      lastTs: ts,
      version: 1,
      mentioned: false,
      following: true,
      updatedAt: new Date(),
    })
    let done = false

    await handleSlackDelivery(message('news', { thread_ts: ts }, { is_ext_shared_channel: true }), {
      fetch: async (url, init) => {
        if (url.endsWith('conversations.info') && !done) {
          done = true
          await setFollow(
            owner,
            { accountId, key: `${accountId}:C1:${ts}`, following: false },
            deps(),
          )
        }

        return slack.fetch(url, init)
      },
    })
    expect(await slackThreads().find({ mentioned: false, following: false }).toArray()).toEqual([])
  })
})

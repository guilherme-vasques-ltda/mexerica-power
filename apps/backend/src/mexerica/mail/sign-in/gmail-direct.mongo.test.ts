// Gmail straight to Google: consent, tokens, mailbox, permissions, switching and giving back. Google is
// simulated and nothing else may be called. Needs TEST_MONGODB_URI.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Collection, ObjectId } from 'mongodb'

import { config } from '@/config'
import { rewrapByokSecrets } from '@/lib/byos/rewrap'
import { closeDb, connectDb, db } from '@/lib/db'
import { teams } from '@/lib/identity/shared'
import { personalCredentials } from '@/models'

import { briefPreferences } from '../../berga/brief-store'
import { disconnectAccount } from '../../google-calendar/connections'
import {
  completeSignIn as completeCalendar,
  finishCallback,
  startSignIn as startCalendar,
} from '../../google-calendar/flow'
import { fakeGoogle } from '../../google-calendar/google.fixture'
import { googleCalendarConnections } from '../../google-calendar/store'
import { googleRevocations } from '../../google-direct-revocations'
import { ACTIVITY_COLLECTION } from '../../plugins/platform/activity'
import { GMAIL_ID } from '../../plugins/platform/registry'
import { COLLECTION, pluginStore } from '../../plugins/platform/store'
import { MAIL_TEAM_DATA } from '../../team-data/mail-data'
import { mailAccounts } from '../accounts'
import { createDraftBody } from '../contract'
import { removeMailOnDeparture } from '../departures'
import { mailDrafts } from '../drafts'
import { letter, peer } from '../follow-up-fixtures'
import { followUps } from '../follow-ups'
import { createGmailConnection } from '../gmail-connection'
import { activateMail, deactivateMail } from '../plugin'
import { stateView } from '../routes'
import { createMailService } from '../service'
import { createTestGmail, gmailMessage } from '../test-gmail'

import { mailSignIns, signInReturned } from './flow'
import { eraseMailConnections } from './grants'
import { createTestGoogle } from './test-google'

import type { Draft, MailAccess, StartSignInBody } from '../contract'
import type { MailScope } from '../plugin'
import type { FollowUpAction } from '../follow-up-policy'
import type { GmailSuspension } from '../../gmail-suspension'

const ENV = {
  LINEAR_TOKEN_ENCRYPTION_KEY: 'a'.repeat(64),
  GOOGLE_GMAIL_OAUTH_CLIENT_ID: 'gmail-client',
  GOOGLE_GMAIL_OAUTH_CLIENT_SECRET: 'gmail-secret',
  MEXERICA_MAIL_GMAIL_DIRECT: 'true',
  MEXERICA_MAIL_FOLLOW_UPS: 'true',
  MEXERICA_MAIL_FOLLOW_UP_STOCK: 'true',
}
const savedEnv = Object.fromEntries(Object.keys(ENV).map((name) => [name, process.env[name]]))
const platform = process.env.MEXERICA_PLUGIN_PLATFORM
const publicUrl = config.agent.publicBackendUrl
const calendarConfig = config.mexericaGoogleCalendar
const ME = 'ana@gmail.com'
const APP = 'i'.repeat(43)
const SCOPE = 'https://www.googleapis.com/auth/gmail.'
const used: string[] = []
let gmail: ReturnType<typeof createTestGmail>
let google: ReturnType<typeof createTestGoogle>
let service: ReturnType<typeof createMailService>
let scope: MailScope
let clock: number
let plugins: number
/** Google's id for the account; another in each test, since a grant is kept while any account uses it. */
let subject: string

const codeOf = (work: Promise<unknown>) =>
  work.then(
    () => 'ok',
    (error: { code?: string }) => error.code,
  )
const deps = () => ({ fetch: google.fetch, now: () => clock, sleep: () => Bun.sleep(5) })
const newService = (suspended?: GmailSuspension) =>
  createMailService(
    async () => {
      throw new Error('Gmail opens no mail server')
    },
    (...args) => {
      plugins++

      return gmail.post(...args)
    },
    suspended,
    deps(),
  )

async function person(teamId = new ObjectId().toHexString()) {
  const who = { teamId, userId: new ObjectId().toHexString() }
  const member = { userId: new ObjectId(who.userId), role: 'MEMBER', joinedAt: new Date() }

  used.push(teamId)
  await teams().updateOne(
    { _id: new ObjectId(teamId) },
    {
      $setOnInsert: {
        name: 'Equipe Teste',
        avatarUrl: '',
        ownerID: new ObjectId(),
        contactEmails: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      $push: { members: member },
    } as never,
    { upsert: true },
  )
  await activateMail(who)

  return who
}

const start = (who: MailScope, access: MailAccess[], more: Partial<StartSignInBody> = {}) =>
  service.startSignIn(who, { provider: 'gmail', access, displayName: '', initiator: APP, ...more })

async function returned(authorizeUrl: string) {
  const back = await signInReturned('gmail', google.approve(authorizeUrl), deps())

  if ('error' in back) throw new Error(back.error)

  return back
}

async function signIn(who: MailScope, access: MailAccess[] = ['read'], accountId?: string) {
  const { authorizeUrl } = await start(who, access, accountId ? { accountId } : {})

  return service.completeSignIn(who, { ...(await returned(authorizeUrl)), initiator: APP })
}

const link = (who: MailScope) =>
  personalCredentials().insertOne({
    _id: new ObjectId(),
    userId: who.userId,
    teamId: who.teamId,
    provider: 'gmail',
    providerUserId: new ObjectId().toHexString(),
    login: ME,
    composioAccountId: `ca_${who.userId}`,
    encryptedRefreshToken: null,
    accessTokenExpiresAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  })
const draftOn = async (accountId: string) =>
  (
    await service.createDraft(
      scope,
      createDraftBody.parse({
        accountId,
        to: [{ name: 'Bia', address: 'bia@example.com' }],
        subject: 'Plan',
        text: 'Hello',
      }),
    )
  ).draft
const send = ({ id, revision, digest }: Draft) => service.send(scope, id, { revision, digest })
const asked = (path: string) => google.state.urls.filter((url) => url.endsWith(path)).length

async function restockedRequest() {
  const account = await signIn(scope, ['read', 'send'])
  const message = letter(false)

  message.payload!.headers!.find(({ name }) => name === 'To')!.value = ME
  gmail.state.messages = [message]
  await briefPreferences().insertOne({
    ...scope,
    email: true,
    timeZone: 'UTC',
    quietStart: 0,
    quietEnd: 0,
    updatedAt: new Date(),
  })
  const connection = createGmailConnection(undefined, undefined, deps())
  const start = Date.now() - 60_000
  let elapsed = 0
  const run = (action: FollowUpAction) =>
    followUps(scope, action, connection, () => new Date(start + ++elapsed * 1_000))
  const found = async () => {
    const result = await run({ action: 'list' })

    if (!('items' in result)) throw new Error('Expected the private list')

    return result.items[0]!
  }

  await run({
    action: 'save',
    accountId: account.id,
    messageId: message.id,
    mode: 'mine',
    dueAt: new Date(start + 14_400_000).toISOString(),
    timeZone: 'UTC',
    peer,
    sentConsent: true,
    stockCondition: {
      item: 'SHOE',
      variant: 'Blue 38',
      minimum: 2,
      expiresAt: new Date(start + 7_200_000).toISOString(),
    },
  })
  const card = await found()
  const target = {
    accountId: account.id,
    messageId: message.id,
    version: card.version,
    sourceId: card.stockCondition!.sourceId,
  }

  await run({ ...target, action: 'stockNotice', choice: 'on' })
  await run({ ...target, action: 'recordStock', revision: 0, available: 0 })
  await run({ ...target, action: 'recordStock', revision: 1, available: 2 })
  const prepare = async (text = 'Available again.') => {
    const notice = (await found()).stockNotice!

    return run({
      ...target,
      action: 'stockReply',
      token: notice.token!,
      episode: notice.proof!.episode,
      revision: notice.proof!.revision,
      from: ME,
      peer,
      subject: 'Proposta 42',
      text,
    })
  }

  return { run, target, found, prepare }
}

async function restockDraft() {
  const request = await restockedRequest()

  await request.prepare()
  const [draft] = await service.drafts(scope)

  expect(draft?.to).toMatchObject([{ address: peer }])
  expect(asked('/messages/send')).toBe(0)

  return { draft: draft!, ...request }
}

test('a restock send rechecks the request after the provider access check', async () => {
  const { draft } = await restockDraft()

  service = newService(async (_scope, operation) => {
    if (operation === 'send') gmail.state.messages.push(letter(false, true, 'Order cancelled.'))

    return false
  })
  expect(await codeOf(send(draft))).toBe('mail_draft_changed')
  expect(asked('/messages/send')).toBe(0)
  expect(await service.drafts(scope)).toMatchObject([{ id: draft.id, state: 'draft' }])
})

test('a restock send does not post if send-only access changes during the last read', async () => {
  const { draft } = await restockDraft()
  let sending = false
  let blocked = false

  service = newService(async (_scope, operation) => {
    if (operation === 'send') {
      sending = true

      return blocked
    }
    if (sending) blocked = true

    return false
  })
  expect(await codeOf(send(draft))).toBe('mail_draft_changed')
  expect(blocked).toBe(true)
  expect(asked('/messages/send')).toBe(0)
})

test('a reopened restock draft is not delivered by its previous sender', async () => {
  const { draft } = await restockDraft()
  let sending = false
  let reopened = false

  service = newService(async (_scope, operation) => {
    if (operation === 'send') sending = true
    if (operation === 'read' && sending && !reopened) {
      reopened = true
      await mailDrafts().updateOne({ _id: draft.id }, { $set: { sendingSince: new Date(0) } })
      await service.reopenDraft(scope, draft.id, draft.revision)
    }

    return false
  })
  expect(await codeOf(send(draft))).toBe('mail_draft_changed')
  expect(reopened).toBe(true)
  expect(asked('/messages/send')).toBe(0)
  expect(await service.drafts(scope)).toMatchObject([
    { id: draft.id, revision: draft.revision + 1, state: 'draft' },
  ])
})

test('a restock refusal cannot reuse the confirmation, even after the first request has ended', async () => {
  const { draft } = await restockDraft()

  gmail.state.fail = { on: '/messages/send', status: 403 }
  expect(await codeOf(send(draft))).toBe('mail_send_refused')
  expect(await codeOf(send(draft))).toBe('mail_draft_changed')
  expect(asked('/messages/send')).toBe(1)
  expect(await service.drafts(scope)).toMatchObject([{ id: draft.id, state: 'draft' }])
})

test('a failed link write does not leave a draft or consume the reviewed restock', async () => {
  const { found, prepare } = await restockedRequest()
  const updateOne: typeof Collection.prototype.updateOne = Reflect.get(
    Collection.prototype,
    'updateOne',
  )
  const writes = spyOn(Collection.prototype, 'updateOne').mockImplementation(function (
    this: Collection,
    ...args: Parameters<typeof updateOne>
  ) {
    const [, update] = args

    if (
      this.collectionName === 'mexerica_mail_accounts' &&
      !Array.isArray(update) &&
      update.$set?.['followUps.$.preparedDraft']
    )
      return Promise.reject(new Error('Draft link write failed'))

    return updateOne.apply(this, args)
  })

  try {
    await expect(prepare()).rejects.toThrow('Draft link write failed')
  } finally {
    writes.mockRestore()
  }
  expect(await service.drafts(scope)).toEqual([])
  expect((await found()).stockNotice?.canPrepare).toBe(true)
  const attempts = await Promise.allSettled([prepare(), prepare()])

  expect(attempts.filter(({ status }) => status === 'fulfilled')).toHaveLength(1)
  expect(await service.drafts(scope)).toHaveLength(1)
  expect(asked('/messages/send')).toBe(0)
})

test('two windows cannot duplicate the latest review when the connection drops after delivery', async () => {
  const { draft, found } = await restockDraft()
  const update = createDraftBody.parse({
    accountId: draft.accountId,
    to: draft.to,
    subject: draft.subject,
    text: 'Reviewed from another device.',
  })
  const edited = await service.updateDraft(scope, draft.id, { ...update, revision: draft.revision })

  expect(await codeOf(send(draft))).toBe('mail_draft_changed')
  expect(asked('/messages/send')).toBe(0)
  gmail.state.fail = { on: '/messages/send', lost: true }
  const attempts = await Promise.allSettled([send(edited), send(edited)])

  expect(attempts.filter(({ status }) => status === 'fulfilled')).toEqual([
    { status: 'fulfilled', value: expect.objectContaining({ state: 'uncertain' }) },
  ])
  expect(await codeOf(send(edited))).toBe('mail_draft_changed')
  expect(asked('/messages/send')).toBe(1)
  expect(gmail.state.sent).toMatchObject([{ threadId: 'ab' }])
  const raw = Buffer.from(gmail.state.sent[0]!.raw, 'base64url').toString('utf8')

  expect(raw).toContain(`To: ${peer}\r\n`)
  expect(raw).toContain('Reviewed from another device.')
  expect(raw).not.toMatch(/(?:^|\r\n)(?:Cc|Bcc):/)
  expect((await found()).version).toBeTruthy()
  expect(await service.drafts(scope)).toMatchObject([{ id: edited.id, state: 'uncertain' }])
})

test('another count requires a fresh draft without creating another alert for the same restock', async () => {
  const { draft, found, prepare, run, target } = await restockDraft()
  const first = (await found()).stockNotice!.proof!

  await run({ ...target, action: 'recordStock', revision: 2, available: 2 })
  expect((await found()).stockNotice?.proof).toMatchObject({ episode: first.episode, revision: 3 })
  expect(await codeOf(send(draft))).toBe('mail_draft_changed')
  await run({ ...target, action: 'recordStock', revision: 3, available: 7 })
  expect((await found()).stockNotice?.proof).toMatchObject({
    episode: first.episode,
    revision: 4,
    available: 7,
  })
  await prepare('Seven available.')
  const drafts = await service.drafts(scope)
  const current = drafts.find(({ id }) => id !== draft.id)!

  expect(drafts).toHaveLength(2)
  expect(current.text).toBe('Seven available.')
  await service.removeDraft(scope, current.id)
  expect((await found()).stockNotice?.canPrepare).toBe(false)
  const notice = (await found()).stockNotice!

  await run({
    ...target,
    action: 'stockNotice',
    choice: 'later',
    token: notice.token,
    episode: notice.proof?.episode,
    revision: notice.proof?.revision,
  })
  expect((await found()).stockNotice?.proof).toBeUndefined()
  expect(await service.drafts(scope)).toMatchObject([{ id: draft.id, state: 'draft' }])
  expect(asked('/messages/send')).toBe(0)
})

beforeAll(async () => {
  if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
    throw new Error('Use an isolated test database')
  await connectDb()
})
beforeEach(async () => {
  Object.assign(process.env, ENV)
  config.agent.publicBackendUrl = 'https://api.example.test'
  config.mexericaGoogleCalendar = {
    ...calendarConfig,
    enabled: true,
    clientId: '200-calendar.apps.example',
    clientSecret: 'calendar-secret',
    agentClientId: undefined,
    encryptionKey: 'c'.repeat(64),
  }
  gmail = createTestGmail(ME)
  google = createTestGoogle(gmail)
  subject = `google-${new ObjectId().toHexString()}`
  google.state.subject = subject
  clock = Date.now()
  plugins = 0
  service = newService()
  scope = await person()
})
afterEach(() => {
  for (const url of google.state.urls)
    expect(new URL(url).hostname).toMatch(/^(?:gmail|oauth2|openidconnect)\.googleapis\.com$/u)
})
afterAll(async () => {
  for (const name of [
    COLLECTION,
    ACTIVITY_COLLECTION,
    'mexerica_mail_accounts',
    'mexerica_mail_drafts',
    'mexerica_mail_draft_files',
    'mexerica_mail_sign_ins',
    'mexerica_berga_brief_preferences',
    'mexerica_google_revocations',
    'personal_credentials',
    'mexerica_google_calendar_connections',
    'mexerica_google_calendar_pending',
  ])
    await db()
      .collection(name)
      .deleteMany({ teamId: { $in: used } })
  await teams().deleteMany({ _id: { $in: used.map((id) => new ObjectId(id)) } })
  await closeDb()
  config.agent.publicBackendUrl = publicUrl
  config.mexericaGoogleCalendar = calendarConfig
  for (const [name, value] of Object.entries(savedEnv))
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
})

test('the consent asks only for what the person chose, with a client of its own', async () => {
  const url = new URL((await start(scope, ['read'])).authorizeUrl)
  const query = url.searchParams

  expect(url.origin).toBe('https://accounts.google.com')
  expect(query.get('client_id')).toBe('gmail-client')
  expect(query.get('redirect_uri')).toBe(
    'https://api.example.test/mexerica-mail/oauth/gmail/callback',
  )
  expect(query.get('scope')).toBe(`openid email ${SCOPE}readonly`)
  expect(query.get('code_challenge_method')).toBe('S256')
  // Would add what the person gave this project before.
  expect(query.has('include_granted_scopes')).toBe(false)
})

test('reads folders, pages and text with no call to Mexerica Plugins', async () => {
  gmail.state.messages = Array.from({ length: 30 }, (_, index) =>
    gmailMessage((index + 1).toString(16), `Subject ${index + 1}.`),
  )
  const account = await signIn(scope)

  expect(account).toMatchObject({ provider: 'gmail', address: ME, direct: ['read'] })
  expect((await service.accounts(scope))[0]).toMatchObject({ status: 'connected' })
  expect((await service.folders(scope, account.id))[0]).toMatchObject({ role: 'inbox', unread: 3 })
  const first = await service.messages(scope, account.id, { folder: 'INBOX' })
  const second = await service.messages(scope, account.id, {
    folder: 'INBOX',
    cursor: first.nextCursor!,
  })

  expect([first.messages.length, second.messages.length]).toEqual([25, 5])
  const message = await service.message(scope, account.id, '1', false)

  expect(message.text).toBe('olá')
  const file = message.attachments.find(({ name }) => name === 'plan.pdf')!
  const { bytes } = await service.attachment(scope, account.id, '1', file.id)

  expect(Buffer.from(bytes).toString()).toBe('file bytes')
  expect(plugins).toBe(0)
})

test('tokens are stored sealed and shown to nobody', async () => {
  const account = await signIn(scope)
  const stored = JSON.stringify([
    await mailAccounts().find({}).toArray(),
    await mailSignIns().find({}).toArray(),
  ])

  for (const token of google.liveTokens()) {
    expect(stored).not.toContain(token)
    expect(JSON.stringify(account)).not.toContain(token)
  }
  expect(await personalCredentials().countDocuments({ userId: scope.userId })).toBe(0)
  const copied = await person()
  const row = (await mailAccounts().findOne({ _id: account.id }))!

  await mailAccounts().insertOne({
    ...row,
    _id: 'copied',
    ownerUserId: copied.userId,
    teamId: copied.teamId,
  })
  expect(await codeOf(service.folders(copied, 'copied'))).toBe('mail_not_found')
})

test('changing and sending each wait for their own permission', async () => {
  gmail.state.messages = [gmailMessage('a1', 'One')]
  const { id } = await signIn(scope)
  const act = () => service.act(scope, id, { messageIds: ['a1'], action: 'archive' })
  const draft = await draftOn(id)

  google.state.urls.length = 0
  expect(await codeOf(act())).toBe('mail_access_organize')
  expect(await codeOf(send(draft))).toBe('mail_access_send')
  expect(google.state.urls).toEqual([])
  expect((await service.drafts(scope))[0]).toMatchObject({
    state: 'draft',
    revision: draft.revision,
  })

  // Google would accept a send with this permission; the person did not allow it here.
  expect(await signIn(scope, ['read', 'organize'], id)).toMatchObject({
    id,
    direct: ['read', 'organize'],
  })
  await act()
  expect(gmail.state.messages[0]!.labelIds).toEqual(['UNREAD'])
  expect(await codeOf(send(draft))).toBe('mail_access_send')
  expect(gmail.state.sent).toEqual([])

  // What was allowed before stays in the next request.
  expect(await signIn(scope, ['read', 'send'], id)).toMatchObject({
    id,
    direct: ['read', 'organize', 'send'],
  })
  expect(await send(draft)).toMatchObject({ state: 'sent' })
  expect(gmail.state.sent).toHaveLength(1)
  expect(plugins).toBe(0)
})

test('a permission unticked at Google is not assumed', async () => {
  google.state.untick = [`${SCOPE}send`]
  expect(await signIn(scope, ['read', 'send'])).toMatchObject({ direct: ['read'] })
  const other = await person()

  google.state.untick = [`${SCOPE}readonly`]
  expect(await codeOf(signIn(other))).toBe('mail_sign_in_access')
  expect(await service.accounts(other)).toEqual([])
})

test('a send is asked once, whatever Google answers', async () => {
  const { id } = await signIn(scope, ['read', 'send'])

  gmail.state.fail = { on: '/messages/send', lost: true }
  expect(await send(await draftOn(id))).toMatchObject({ state: 'uncertain' })
  expect([asked('/messages/send'), gmail.state.sent.length]).toEqual([1, 1])
  gmail.state.fail = { on: '/messages/send', status: 503 }
  expect(await send(await draftOn(id))).toMatchObject({ state: 'uncertain' })
  gmail.state.fail = undefined
  google.state.always401On = '/messages/send'
  expect(await codeOf(send(await draftOn(id)))).toBe('mail_send_refused')
  expect([asked('/messages/send'), gmail.state.sent.length]).toEqual([3, 1])
})

test('signing in to an address already connected keeps its account and drafts, and one route', async () => {
  await link(scope)
  const before = await service.connectGmail(scope, { address: ME, displayName: 'Ana' })
  const draft = await draftOn(before.id)

  plugins = 0
  const after = await signIn(scope, ['read', 'send'])

  expect(after).toMatchObject({ id: before.id, displayName: 'Ana', color: before.color })
  expect(await service.accounts(scope)).toHaveLength(1)
  expect((await service.drafts(scope)).map(({ id }) => id)).toEqual([draft.id])
  expect(await service.gmailChoices(scope)).toEqual({ addresses: [] })
  expect(await codeOf(service.connectGmail(scope, { address: ME, displayName: '' }))).toBe(
    'mail_account_exists',
  )
  plugins = 0
  expect(await send(draft)).toMatchObject({ state: 'sent' })
  expect([plugins, gmail.state.sent.length]).toEqual([0, 1])

  // And back, with the drafts of the meantime.
  const kept = await draftOn(before.id)

  expect(await service.leaveSignIn(scope, before.id)).toMatchObject({
    id: before.id,
    status: 'connected',
  })
  expect(google.state.revoked).toEqual([subject])
  google.state.urls.length = 0
  expect(await send(kept)).toMatchObject({ state: 'sent' })
  expect([google.state.urls.length, gmail.state.sent.length]).toEqual([0, 2])
  expect(plugins).toBeGreaterThan(0)
})

test('without a connection to go back to, leaving asks to connect again', async () => {
  const { id } = await signIn(scope)

  expect(await service.leaveSignIn(scope, id)).toMatchObject({ status: 'reconnect' })
  expect(await codeOf(service.folders(scope, id))).toBe('mail_gmail_reconnect')
  expect(await codeOf(service.leaveSignIn(scope, id))).toBe('mail_not_found')
})

test('another Google account changes nothing and is given back', async () => {
  const { id } = await signIn(scope)

  gmail.state.address = 'someone@gmail.com'
  google.state.subject = 'google-someone'
  expect(await codeOf(signIn(scope, ['read', 'send'], id))).toBe('mail_sign_in_other_account')
  expect(google.state.revoked).toEqual(['google-someone'])
  expect(await service.accounts(scope)).toMatchObject([{ id, address: ME, direct: ['read'] }])
})

test('only the app, person and team that started can finish, once and in time', async () => {
  const teammate = await person(scope.teamId)
  const back = await returned((await start(scope, ['read'])).authorizeUrl)
  const finish = (who: MailScope, initiator = APP, code = back.code) =>
    codeOf(service.completeSignIn(who, { state: back.state, code, initiator }))

  expect(await finish(teammate)).toBe('mail_sign_in_expired')
  expect(await finish(scope, 'x'.repeat(43))).toBe('mail_sign_in_expired')
  expect(await finish(scope, APP, 'guess')).toBe('mail_sign_in_expired')
  expect(google.state.urls).toEqual([])
  expect(await signInReturned('gmail', { state: back.state, code: 'again' }, deps())).toEqual({
    error: 'mail_sign_in_expired',
  })
  expect(await finish(scope)).toBe('ok')
  expect(await finish(scope)).toBe('mail_sign_in_expired')

  const late = google.approve((await start(scope, ['read'])).authorizeUrl)

  clock += 11 * 60_000
  expect(await signInReturned('gmail', late, deps())).toEqual({ error: 'mail_sign_in_expired' })
  expect(await signInReturned('gmail', { state: 'made-up', code: 'x' }, deps())).toEqual({
    error: 'mail_sign_in_expired',
  })
})

test('someone who left before finishing gets no account', async () => {
  const back = await returned((await start(scope, ['read'])).authorizeUrl)

  await teams().updateOne({ _id: new ObjectId(scope.teamId) }, {
    $set: { 'members.0.deletedAt': new Date() },
  } as never)
  expect(await codeOf(service.completeSignIn(scope, { ...back, initiator: APP }))).not.toBe('ok')
  expect(await mailAccounts().countDocuments({ teamId: scope.teamId })).toBe(0)
  expect(google.state.urls).toEqual([])
})

test('an old token is renewed once for all the requests waiting for it', async () => {
  const { id } = await signIn(scope)

  clock += 2 * 3_600_000
  await Promise.all([1, 2, 3].map(() => service.folders(scope, id)))
  expect(google.state.renewals).toBe(1)
  // Refused before its date: renewed once more, and the reading goes on.
  google.state.refuseAccess = new Set(google.liveTokens())
  expect(await codeOf(service.folders(scope, id))).toBe('ok')
})

test('a renewal Google refuses asks the person to sign in again and stops asking', async () => {
  const { id } = await signIn(scope)

  clock += 2 * 3_600_000
  google.state.failRenewal = 'down'
  expect(await codeOf(service.folders(scope, id))).toBe('mail_gmail_unreachable')
  expect((await service.accounts(scope))[0]).toMatchObject({ status: 'connected' })
  google.state.failRenewal = 'invalid_grant'
  expect(await codeOf(service.folders(scope, id))).toBe('mail_sign_in_again')
  expect((await service.accounts(scope))[0]).toMatchObject({ status: 'reconnect' })
  const { renewals } = google.state

  expect(await codeOf(service.folders(scope, id))).toBe('mail_sign_in_again')
  expect(google.state.renewals).toBe(renewals)
  google.state.failRenewal = undefined
  expect(await signIn(scope, ['read'], id)).toMatchObject({ id, status: 'connected' })
  expect(await codeOf(service.folders(scope, id))).toBe('ok')
})

test('the same Google account in two teams is given back only by the last one', async () => {
  const other = await person()
  const [one, two] = [await signIn(scope), await signIn(other)]

  await service.remove(scope, one.id)
  expect(google.state.revoked).toEqual([])
  expect(await codeOf(service.folders(other, two.id))).toBe('ok')
  await service.remove(other, two.id)
  expect(google.state.revoked).toEqual([subject])
})

test('a revocation Google did not confirm waits sealed, and a new sign-in cancels it', async () => {
  const { id } = await signIn(scope)
  const waiting = () => googleRevocations().find({ teamId: scope.teamId }).toArray()

  google.state.revokeDown = true
  await service.remove(scope, id)
  expect(await waiting()).toMatchObject([{ provider: 'gmail', subject }])
  for (const token of google.liveTokens())
    expect(JSON.stringify(await waiting())).not.toContain(token)
  google.state.revokeDown = false
  await signIn(scope)
  expect(await waiting()).toEqual([])
})

test('the Calendar of the same Google account and Gmail end apart from each other', async () => {
  const calendar = fakeGoogle()
  const connectCalendar = async () => {
    const { authorizeUrl } = await startCalendar({ ...scope, initiator: APP }, calendar)
    const back = await finishCallback(calendar.approve(authorizeUrl, subject), calendar)

    if (!('code' in back)) throw new Error(back.error)

    return completeCalendar({ ...scope, ...back, initiator: APP }, calendar)
  }
  const stored = () => googleCalendarConnections().findOne({ teamId: scope.teamId })

  calendar.account(subject, ME)
  await connectCalendar()
  const before = await stored()
  const first = await signIn(scope)
  const calls = calendar.calls.length

  await service.remove(scope, first.id)
  expect(google.state.revoked).toEqual([subject])
  expect(await stored()).toEqual(before)
  expect(calendar.calls).toHaveLength(calls)

  const second = await signIn(scope)

  await disconnectAccount({ ...scope, id: before!._id.toHexString() }, calendar)
  expect(await stored()).toBeNull()
  expect(google.state.revoked).toEqual([subject])
  expect(await codeOf(service.folders(scope, second.id))).toBe('ok')
})

test("a client from the Calendar's Google project is not offered", async () => {
  process.env.GOOGLE_GMAIL_OAUTH_CLIENT_ID = '100-gmail.apps.example'
  expect(stateView(true).mail.signIn).toEqual(['gmail'])
  process.env.GOOGLE_GMAIL_OAUTH_CLIENT_ID = '200-gmail.apps.example'
  expect(stateView(true).mail.signIn).toEqual([])
  expect(await codeOf(start(scope, ['read']))).toBe('mail_gmail_off')
})

test('leaving the team and erasing take the account and give it back', async () => {
  const { fetch } = globalThis

  globalThis.fetch = google.fetch as typeof fetch
  try {
    await signIn(scope)
    await start(scope, ['read'])
    await removeMailOnDeparture(scope.teamId, scope.userId)
    expect(await mailAccounts().countDocuments({ teamId: scope.teamId })).toBe(0)
    expect(await mailSignIns().countDocuments({ teamId: scope.teamId })).toBe(0)
    expect(google.state.revoked).toEqual([subject])

    const other = await person()

    await signIn(other)
    for (const entry of MAIL_TEAM_DATA) await entry.eraseAccount?.(other.userId)
    expect(await mailAccounts().countDocuments({ teamId: other.teamId })).toBe(0)
    expect(google.state.revoked).toHaveLength(2)
  } finally {
    globalThis.fetch = fetch
  }
})

test('switched off, nothing is asked of Google and the account can go back', async () => {
  await link(scope)
  const { id } = await signIn(scope)

  expect(stateView(true).mail.signIn).toEqual(['gmail'])
  process.env.MEXERICA_MAIL_GMAIL_DIRECT = 'false'
  google.state.urls.length = 0
  expect(stateView(true).mail.signIn).toEqual([])
  expect(await codeOf(start(scope, ['read']))).toBe('mail_gmail_off')
  expect(await codeOf(service.folders(scope, id))).toBe('mail_gmail_off')
  expect(google.state.urls).toEqual([])
  expect(await service.leaveSignIn(scope, id)).toMatchObject({ status: 'connected' })
  expect(await codeOf(service.folders(scope, id))).toBe('ok')
})

test('E-mail switched off starts, finishes and reads nothing, and keeps the account', async () => {
  const { id } = await signIn(scope, ['read', 'send'])
  const draft = await draftOn(id)
  const back = await returned((await start(scope, ['read'])).authorizeUrl)

  await deactivateMail(scope)
  google.state.urls.length = 0
  expect(await codeOf(start(scope, ['read']))).toBe('mail_inactive')
  expect(await codeOf(service.completeSignIn(scope, { ...back, initiator: APP }))).toBe(
    'mail_inactive',
  )
  expect(await codeOf(service.folders(scope, id))).toBe('mail_inactive')
  expect(await codeOf(send(draft))).toBe('mail_inactive')
  expect(google.state.urls).toEqual([])
  await activateMail(scope)
  expect(await service.accounts(scope)).toMatchObject([{ id, status: 'connected' }])
  expect(await send(draft)).toMatchObject({ state: 'sent' })
})

describe('Gmail switched off by the plugin platform', () => {
  const key = (subjectKind: 'team' | 'user' | 'channel', subjectId: string) => ({
    teamId: scope.teamId,
    pluginId: GMAIL_ID,
    instanceId: 'default',
    subjectKind,
    subjectId,
  })
  const switchOff = (kind: 'team' | 'user' | 'channel', id: string) =>
    pluginStore.create({
      ...key(kind, id),
      ...(kind === 'user' ? { ownerUserId: id } : {}),
      declaration: { version: '1.0.0', fingerprint: 'x' },
    })

  beforeEach(() => {
    process.env.MEXERICA_PLUGIN_PLATFORM = 'true'
  })
  afterEach(() => {
    if (platform === undefined) delete process.env.MEXERICA_PLUGIN_PLATFORM
    else process.env.MEXERICA_PLUGIN_PLATFORM = platform
  })

  test.each(['team', 'user'] as const)('for the %s, nothing is asked of Google', async (kind) => {
    const { id } = await signIn(scope, ['read', 'send'])
    const draft = await draftOn(id)
    const back = await returned((await start(scope, ['read'])).authorizeUrl)

    await switchOff(kind, kind === 'team' ? scope.teamId : scope.userId)
    google.state.urls.length = 0
    expect(await codeOf(start(scope, ['read']))).toBe('mail_gmail_off')
    expect(await codeOf(service.completeSignIn(scope, { ...back, initiator: APP }))).toBe(
      'mail_gmail_off',
    )
    expect(await codeOf(service.folders(scope, id))).toBe('mail_gmail_off')
    expect(await codeOf(send(draft))).toBe('mail_gmail_off')
    expect(await service.accounts(scope)).toMatchObject([{ id, status: 'connected', off: true }])
    expect(google.state.urls).toEqual([])
    expect(await service.drafts(scope)).toMatchObject([{ id: draft.id, state: 'draft' }])

    const other = await person()

    expect(await codeOf(service.folders(other, (await signIn(other)).id))).toBe('ok')
    process.env.MEXERICA_PLUGIN_PLATFORM = 'false'
    expect(await codeOf(service.folders(scope, id))).toBe('ok')
  })

  test('for sending only, reading goes on and the draft stays', async () => {
    const { id } = await signIn(scope, ['read', 'send'])
    const draft = await draftOn(id)
    const record = await pluginStore.create({
      ...key('user', scope.userId),
      ownerUserId: scope.userId,
      denied: ['send:Gmail message'],
      declaration: { version: '1.0.0', fingerprint: 'x' },
    })

    await pluginStore.update(key('user', scope.userId), record.revision, {
      desired: 'active',
      effective: 'active',
    })
    expect(await codeOf(service.folders(scope, id))).toBe('ok')
    expect(await codeOf(send(draft))).toBe('mail_send_refused')
    expect(asked('/messages/send')).toBe(0)
    expect(await service.drafts(scope)).toMatchObject([{ id: draft.id, state: 'draft' }])
  })

  test('for one connection of Connectors, this sign-in goes on', async () => {
    const { insertedId } = await link(scope)
    const { id } = await signIn(scope)

    await switchOff('channel', insertedId.toHexString())
    expect((await service.accounts(scope))[0]).not.toHaveProperty('off')
    expect(await codeOf(service.folders(scope, id))).toBe('ok')
    await service.leaveSignIn(scope, id)
    expect(await codeOf(service.folders(scope, id))).toBe('mail_gmail_off')
  })
})

test('a key rotation reseals the tokens', async () => {
  const { id } = await signIn(scope)
  const KEY = 'LINEAR_TOKEN_ENCRYPTION_KEY'

  await eraseMailConnections({ _id: 'copied' }, deps())
  process.env[`${KEY}_PREVIOUS`] = process.env[KEY]
  process.env[KEY] = 'b'.repeat(64)
  try {
    const counts = (await rewrapByokSecrets({ dryRun: false })).mexerica_mail_accounts!

    expect(counts).toMatchObject({ failed: 0, unmapped: 0 })
    expect(counts.rewrapped).toBeGreaterThan(0)
  } finally {
    delete process.env[`${KEY}_PREVIOUS`]
  }
  expect(await codeOf(service.folders(scope, id))).toBe('ok')
})

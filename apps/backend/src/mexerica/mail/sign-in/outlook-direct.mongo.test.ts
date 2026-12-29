// Outlook straight to Microsoft: consent, tokens that replace each other, mailbox, permissions and sending.
// Microsoft is simulated and nothing else may be called. Needs TEST_MONGODB_URI.
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'
import { teams } from '@/lib/identity/shared'
import { personalCredentials } from '@/models'

import { googleRevocations } from '../../google-direct-revocations'
import { ACTIVITY_COLLECTION } from '../../plugins/platform/activity'
import { GMAIL_ID } from '../../plugins/platform/registry'
import { COLLECTION, pluginStore } from '../../plugins/platform/store'
import { mailAccounts } from '../accounts'
import { createDraftBody } from '../contract'
import { removeMailOnDeparture } from '../departures'
import { mailDrafts } from '../drafts'
import { activateMail, deactivateMail } from '../plugin'
import { stateView } from '../routes'
import { createMailService } from '../service'
import { createTestOutlook, outlookFile, outlookMessage } from '../test-outlook'

import { mailSignIns, signInReturned } from './flow'
import { createTestMicrosoft } from './test-microsoft'

import type { ActionBody, Draft, MailAccess, StartSignInBody } from '../contract'
import type { MailScope } from '../plugin'

const ENV = {
  LINEAR_TOKEN_ENCRYPTION_KEY: 'a'.repeat(64),
  MICROSOFT_MAIL_OAUTH_CLIENT_ID: 'outlook-client',
  MICROSOFT_MAIL_OAUTH_CLIENT_SECRET: 'outlook-secret',
  MEXERICA_MAIL_OUTLOOK_DIRECT: 'true',
}
const savedEnv = Object.fromEntries(Object.keys(ENV).map((name) => [name, process.env[name]]))
const publicUrl = config.agent.publicBackendUrl
const ME = 'ana@outlook.com'
const APP = 'i'.repeat(43)
const GRAPH = 'https://graph.microsoft.com/'
const ALL: MailAccess[] = ['read', 'organize', 'send']
const MB = 1024 * 1024
const used: string[] = []
let outlook: ReturnType<typeof createTestOutlook>
let microsoft: ReturnType<typeof createTestMicrosoft>
let service: ReturnType<typeof createMailService>
let scope: MailScope
let clock: number

const codeOf = (work: Promise<unknown>) =>
  work.then(
    () => 'ok',
    (error: { code?: string }) => error.code,
  )
const deps = () => ({ fetch: microsoft.fetch, now: () => clock, sleep: () => Bun.sleep(5) })

async function person(teamId = new ObjectId().toHexString()): Promise<MailScope> {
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
  service.startSignIn(who, {
    provider: 'outlook',
    access,
    displayName: '',
    initiator: APP,
    ...more,
  })

async function returned(authorizeUrl: string) {
  const back = await signInReturned('outlook', microsoft.approve(authorizeUrl), deps())

  if ('error' in back) throw new Error(back.error)

  return back
}

async function signIn(who: MailScope, access: MailAccess[] = ['read'], accountId?: string) {
  const { authorizeUrl } = await start(who, access, accountId ? { accountId } : {})

  return service.completeSignIn(who, { ...(await returned(authorizeUrl)), initiator: APP })
}

const write = async (accountId: string, change: object = {}) =>
  (
    await service.createDraft(
      scope,
      createDraftBody.parse({
        accountId,
        to: [{ name: 'Bia', address: 'bia@example.com' }],
        subject: 'Plan',
        text: 'Hello',
        ...change,
      }),
    )
  ).draft
const attach = (draft: Draft, name: string, bytes: Buffer) =>
  service.attach(scope, draft.id, draft.revision, { name, type: 'application/pdf', bytes })
const send = ({ id, revision, digest }: Draft) => service.send(scope, id, { revision, digest })
const act = (id: string, messageIds: string[], action: ActionBody['action']) =>
  service.act(scope, id, { messageIds, action })
const asked = (path: string) => microsoft.state.urls.filter((url) => url.endsWith(path)).length

beforeAll(async () => {
  if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
    throw new Error('Use an isolated test database')
  await connectDb()
})
beforeEach(async () => {
  Object.assign(process.env, ENV)
  config.agent.publicBackendUrl = 'https://api.example.test'
  outlook = createTestOutlook(ME)
  outlook.state.id = `ms-${new ObjectId().toHexString()}`
  microsoft = createTestMicrosoft(outlook)
  clock = Date.now()
  service = createMailService(
    async () => {
      throw new Error('Outlook opens no mail server')
    },
    async () => {
      throw new Error('Mexerica Plugins must not be called')
    },
    undefined,
    deps(),
    outlook.upload,
  )
  scope = await person()
})
afterEach(() => {
  for (const url of microsoft.state.urls)
    expect(new URL(url).hostname).toMatch(/^(?:login\.microsoftonline|graph\.microsoft)\.com$/u)
})
afterAll(async () => {
  for (const name of [
    COLLECTION,
    ACTIVITY_COLLECTION,
    'mexerica_mail_accounts',
    'mexerica_mail_drafts',
    'mexerica_mail_draft_files',
    'mexerica_mail_sign_ins',
  ])
    await db()
      .collection(name)
      .deleteMany({ teamId: { $in: used } })
  await teams().deleteMany({ _id: { $in: used.map((id) => new ObjectId(id)) } })
  await closeDb()
  config.agent.publicBackendUrl = publicUrl
  for (const [name, value] of Object.entries(savedEnv))
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
})

test('the consent is for personal and work accounts, as the person, and only for what they chose', async () => {
  const scopesOf = async (access: MailAccess[]) => {
    const url = new URL((await start(scope, access)).authorizeUrl)

    expect(url.origin + url.pathname).toBe(
      'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    )
    expect(url.searchParams.get('client_id')).toBe('outlook-client')
    expect(url.searchParams.get('redirect_uri')).toBe(
      'https://api.example.test/mexerica-mail/oauth/outlook/callback',
    )
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')

    return url.searchParams.get('scope')!.replaceAll(GRAPH, '').split(' ')
  }

  expect(await scopesOf(['read'])).toEqual(['offline_access', 'User.Read', 'Mail.Read'])
  expect(await scopesOf(['read', 'send'])).toEqual([
    'offline_access',
    'User.Read',
    'Mail.Read',
    'Mail.Send',
  ])
  expect(await scopesOf(ALL)).toEqual([
    'offline_access',
    'User.Read',
    'Mail.Read',
    'Mail.ReadWrite',
    'Mail.Send',
  ])
})

test('reads folders, pages, text and files, with names that survive a move', async () => {
  const { id } = await signIn(scope)

  outlook.state.messages = Array.from({ length: 30 }, (_, index) =>
    outlookMessage(`m${index + 1}`, `Subject ${index + 1}.`),
  )
  const folders = await service.folders(scope, id)
  const first = await service.messages(scope, id, { folder: 'INBOX' })
  const second = await service.messages(scope, id, { folder: 'INBOX', cursor: first.nextCursor! })

  expect(folders.map(({ role }) => role)).toEqual([
    'inbox',
    'sent',
    'drafts',
    'junk',
    'trash',
    'other',
    'other',
  ])
  expect([first.messages.length, second.messages.length, second.nextCursor]).toEqual([25, 5, null])
  expect((await service.message(scope, id, 'm1', false)).text).toContain('olá')
  const { bytes } = await service.attachment(scope, id, 'm1', 'f1')

  expect(Buffer.from(bytes).toString()).toBe('a,b')
  for (const { headers } of outlook.state.asked)
    if (headers.prefer !== undefined) expect(headers.prefer).toBe('IdType="ImmutableId"')
  const inMailbox = outlook.state.asked.filter(({ path }) => path.includes('/messages'))

  expect(inMailbox.length).toBeGreaterThan(0)
  expect(inMailbox.every(({ headers }) => headers.prefer === 'IdType="ImmutableId"')).toBe(true)
})

test('tokens are stored sealed and shown to nobody; Bots get no connection', async () => {
  const account = await signIn(scope)
  const stored = JSON.stringify(await mailAccounts().findOne({ _id: account.id }))

  expect(account).toMatchObject({ provider: 'outlook', address: ME, direct: ['read'] })
  for (const token of microsoft.tokens())
    expect([stored.includes(token), JSON.stringify(account).includes(token)]).toEqual([
      false,
      false,
    ])
  expect(await personalCredentials().countDocuments({ userId: scope.userId })).toBe(0)
  const teammate = await person(scope.teamId)

  expect(await codeOf(service.folders(teammate, account.id))).toBe('mail_not_found')
})

test('changing and sending each wait for their own permission', async () => {
  const { id } = await signIn(scope)

  outlook.state.messages = [outlookMessage('a1', 'Hi')]
  expect(await codeOf(act(id, ['a1'], 'read'))).toBe('mail_access_organize')
  const draft = await write(id)

  expect(await codeOf(send(draft))).toBe('mail_access_send')
  expect((await service.drafts(scope))[0]).toMatchObject({ state: 'draft' })
  expect([outlook.state.messages[0]!.isRead, outlook.state.sent.length]).toEqual([false, 0])

  expect(await signIn(scope, ['send'], id)).toMatchObject({ id, direct: ['read', 'send'] })
  expect(await send(draft)).toMatchObject({ state: 'sent', savedToSent: true })
  expect(await codeOf(act(id, ['a1'], 'trash'))).toBe('mail_access_organize')
  expect(await signIn(scope, ['organize'], id)).toMatchObject({ id, direct: ALL })
  await act(id, ['a1'], 'trash')
  expect(outlook.state.messages[0]!.folder).toBe('deleteditems')
})

test('a permission left out, or one allowed long ago, is not assumed', async () => {
  microsoft.state.withhold = ['Mail.Send']
  expect(await signIn(scope, ['read', 'send'])).toMatchObject({ direct: ['read'] })
  microsoft.state.withhold = ['Mail.Read']
  expect(await codeOf(signIn(await person()))).toBe('mail_sign_in_access')

  const other = await person()

  Object.assign(microsoft.state, { withhold: [], before: ['Mail.ReadWrite', 'Mail.Send'] })
  outlook.state.messages = [outlookMessage('a1', 'Hi')]
  const { id, direct } = await signIn(other)

  expect(direct).toEqual(['read'])
  expect(await codeOf(service.act(other, id, { messageIds: ['a1'], action: 'read' }))).toBe(
    'mail_access_organize',
  )
})

test('each renewal replaces both tokens, once for all who wait, and asks for nothing more', async () => {
  const { id } = await signIn(scope, ['read', 'send'])

  for (const round of [1, 2, 3]) {
    clock += 2 * 3_600_000
    await Promise.all([1, 2, 3].map(() => service.folders(scope, id)))
    expect(microsoft.state.renewals).toHaveLength(round)
  }
  expect(new Set(microsoft.state.renewals)).toEqual(
    new Set([`offline_access ${GRAPH}User.Read ${GRAPH}Mail.Read ${GRAPH}Mail.Send`]),
  )
  microsoft.state.refuseAccess = new Set(microsoft.tokens())
  expect(await codeOf(service.folders(scope, id))).toBe('ok')
})

test('an organization that asks for the person again stops the account until they sign in', async () => {
  for (const reason of ['invalid_grant', 'interaction_required']) {
    const who = await person()
    const { id } = await signIn(who)

    clock += 2 * 3_600_000
    microsoft.state.failRenewal = 'down'
    expect(await codeOf(service.folders(who, id))).toBe('mail_outlook_unreachable')
    expect((await service.accounts(who))[0]).toMatchObject({ status: 'connected' })
    microsoft.state.failRenewal = reason
    expect(await codeOf(service.folders(who, id))).toBe('mail_sign_in_again')
    expect((await service.accounts(who))[0]).toMatchObject({ status: 'reconnect' })
    microsoft.state.failRenewal = undefined
    expect(await signIn(who, ['read'], id)).toMatchObject({ id, status: 'connected' })
    expect(await codeOf(service.folders(who, id))).toBe('ok')
  }
})

test('too many requests, a missing item and a silent server each say what happened', async () => {
  const { id } = await signIn(scope)

  for (const [status, code] of [
    [429, 'mail_busy'],
    [503, 'mail_outlook_unreachable'],
    [404, 'mail_not_found'],
    [403, 'mail_sign_in_again'],
  ] as const) {
    outlook.state.fail = { on: '/messages', status }
    expect([status, await codeOf(service.messages(scope, id, { folder: 'inbox' }))]).toEqual([
      status,
      code,
    ])
  }
})

test('an account with no mailbox, or a sign-in the organization refused, connects nothing', async () => {
  microsoft.state.noMailbox = true
  expect(await codeOf(signIn(scope))).toBe('mail_sign_in_refused')
  const { state } = microsoft.approve((await start(scope, ['read'])).authorizeUrl)

  expect(await signInReturned('outlook', { state, error: 'access_denied' }, deps())).toEqual({
    error: 'access_denied',
  })
  expect(await mailAccounts().countDocuments({ teamId: scope.teamId })).toBe(0)
  expect(await mailSignIns().countDocuments({ teamId: scope.teamId })).toBe(0)
})

test('a sign-in of one provider is never finished by the return of another', async () => {
  const back = microsoft.approve((await start(scope, ['read'])).authorizeUrl)

  process.env.GOOGLE_GMAIL_OAUTH_CLIENT_ID = 'gmail-client'
  process.env.GOOGLE_GMAIL_OAUTH_CLIENT_SECRET = 'gmail-secret'
  try {
    expect(await signInReturned('gmail', back, deps())).toEqual({ error: 'mail_sign_in_expired' })
  } finally {
    delete process.env.GOOGLE_GMAIL_OAUTH_CLIENT_ID
    delete process.env.GOOGLE_GMAIL_OAUTH_CLIENT_SECRET
  }
  expect('code' in (await signInReturned('outlook', back, deps()))).toBe(true)
})

test('another account changes nothing, and signing in again keeps drafts, name and color', async () => {
  const first = await signIn(scope)
  const draft = await write(first.id)

  outlook.state.address = 'someone@outlook.com'
  expect(await codeOf(signIn(scope, ['read', 'send'], first.id))).toBe('mail_sign_in_other_account')
  outlook.state.address = ME
  expect(await signIn(scope)).toMatchObject({ id: first.id, color: first.color })
  expect(await service.accounts(scope)).toHaveLength(1)
  expect((await service.drafts(scope)).map(({ id }) => id)).toEqual([draft.id])
})

test('a send is asked once, whatever Microsoft answers', async () => {
  const { id } = await signIn(scope, ['read', 'send'])

  outlook.state.messages = [outlookMessage('a1', 'Plan')]
  const reply = await write(id, {
    replyTo: 'a1',
    bcc: [{ name: '', address: 'dani@example.com' }],
  })

  expect(await send(reply)).toMatchObject({ state: 'sent' })
  expect(outlook.state.sent[0]!.mime).toMatch(/^Bcc: dani@example\.com/mu)
  expect(outlook.state.sent[0]!.mime).toMatch(/^In-Reply-To: <a1@example\.com>/mu)
  outlook.state.fail = { on: '/me/sendMail', lost: true }
  const lost = await write(id)

  expect(await send(lost)).toMatchObject({ state: 'uncertain' })
  outlook.state.fail = undefined
  expect(await codeOf(send(lost))).not.toBe('ok')
  expect([asked('/me/sendMail'), outlook.state.sent.length]).toEqual([2, 2])
  outlook.state.fail = { on: '/me/sendMail', status: 503 }
  expect(await send(await write(id))).toMatchObject({ state: 'uncertain' })
  outlook.state.fail = { on: '/me/sendMail', status: 400 }
  expect(await codeOf(send(await write(id)))).toBe('mail_send_refused')
  outlook.state.fail = undefined
  microsoft.state.always401On = '/me/sendMail'
  expect(await codeOf(send(await write(id)))).toBe('mail_send_refused')
  expect([asked('/me/sendMail'), outlook.state.sent.length]).toEqual([5, 2])
})

test('a large message says it also needs the permission to change, then goes in parts', async () => {
  const { id } = await signIn(scope, ['read', 'send'])
  const large = 7 * MB
  const draft = await attach(await write(id), 'large.pdf', Buffer.alloc(large, 1))

  expect(await codeOf(send(draft))).toBe('mail_access_organize')
  expect((await service.drafts(scope))[0]).toMatchObject({ state: 'draft' })
  await signIn(scope, ['organize'], id)
  expect(await send(draft)).toMatchObject({ state: 'sent' })
  expect(outlook.state.sent).toHaveLength(1)
  expect(outlook.state.sent[0]!.files).toEqual([{ name: 'large.pdf', bytes: large }])
  expect(outlook.state.uploads.reduce((sum, { bytes }) => sum + bytes, 0)).toBe(large)
  expect(outlook.drafts.size).toBe(0)
})

test('a file that fails to go up, or a switch-off meanwhile, sends nothing and leaves no draft there', async () => {
  const { id } = await signIn(scope, ALL)

  for (const failure of [
    { uploadOk: false },
    { uploadOk: true, uploadUrl: 'https://outlook.office.com.evil.example/x' },
  ]) {
    Object.assign(outlook.state, failure, { uploads: [] })
    const draft = await attach(await write(id), 'large.pdf', Buffer.alloc(4 * MB))

    expect(await codeOf(send(draft))).toBe('mail_send_refused')
    if (failure.uploadUrl) expect(outlook.state.uploads).toEqual([])
    await mailDrafts().deleteMany({ teamId: scope.teamId })
  }
  Object.assign(outlook.state, {
    uploadUrl: 'https://outlook.office.com/api/upload/opaque',
    uploaded: () => deactivateMail(scope),
  })
  expect(
    await codeOf(send(await attach(await write(id), 'large.pdf', Buffer.alloc(4 * MB)))),
  ).not.toBe('ok')
  expect([outlook.state.sent.length, outlook.drafts.size]).toEqual([0, 0])
})

test('a forwarded message names the file kept elsewhere', async () => {
  const { id } = await signIn(scope, ['read', 'send'])
  const message = outlookMessage('a1', 'Plan')

  message.files.push(
    outlookFile('f3', 'shared.docx', 'application/octet-stream', '', {
      '@odata.type': '#microsoft.graph.referenceAttachment',
    }),
  )
  outlook.state.messages = [message]
  const body = createDraftBody.parse({
    accountId: id,
    to: [],
    subject: 'Fwd',
    text: '',
    forward: 'a1',
  })

  expect((await service.createDraft(scope, body)).leftOut).toEqual(['shared.docx'])
  expect(await codeOf(service.attachment(scope, id, 'a1', 'f3'))).toBe('mail_file_elsewhere')
})

test('removing it or leaving the team forgets the tokens; Microsoft has nothing to be asked', async () => {
  const { id } = await signIn(scope)

  microsoft.state.urls.length = 0
  await service.remove(scope, id)
  await signIn(scope)
  microsoft.state.urls.length = 0
  await removeMailOnDeparture(scope.teamId, scope.userId)
  expect(await mailAccounts().countDocuments({ teamId: scope.teamId })).toBe(0)
  expect(microsoft.state.urls).toEqual([])
  expect(await googleRevocations().countDocuments({ teamId: scope.teamId })).toBe(0)
})

test('switched off, nothing is asked and the account waits', async () => {
  const { id } = await signIn(scope)

  expect(stateView(true).mail.signIn).toContain('outlook')
  process.env.MEXERICA_MAIL_OUTLOOK_DIRECT = 'false'
  microsoft.state.urls.length = 0
  expect(stateView(true).mail.signIn).not.toContain('outlook')
  expect(await codeOf(start(scope, ['read']))).toBe('mail_outlook_off')
  expect(await codeOf(service.folders(scope, id))).toBe('mail_outlook_off')
  expect(microsoft.state.urls).toEqual([])
  expect(await service.accounts(scope)).toMatchObject([{ id, status: 'connected' }])
  process.env.MEXERICA_MAIL_OUTLOOK_DIRECT = 'true'
  expect(await codeOf(service.folders(scope, id))).toBe('ok')
})

test('E-mail or Outlook switched off starts, finishes and sends nothing, and the draft waits', async () => {
  const { id } = await signIn(scope, ['read', 'send'])
  const draft = await write(id)
  const back = await returned((await start(scope, ['read'])).authorizeUrl)
  const refused = async (code: string) => {
    microsoft.state.urls.length = 0
    expect(await codeOf(start(scope, ['read']))).toBe(code)
    expect(await codeOf(service.completeSignIn(scope, { ...back, initiator: APP }))).toBe(code)
    expect(await codeOf(service.folders(scope, id))).toBe(code)
    expect(await codeOf(send(draft))).toBe(code)
    expect(microsoft.state.urls).toEqual([])
  }

  await deactivateMail(scope)
  await refused('mail_inactive')
  await activateMail(scope)
  process.env.MEXERICA_MAIL_OUTLOOK_DIRECT = 'false'
  await refused('mail_outlook_off')
  process.env.MEXERICA_MAIL_OUTLOOK_DIRECT = 'true'
  expect(await service.accounts(scope)).toMatchObject([{ id, status: 'connected' }])
  expect(await send(draft)).toMatchObject({ state: 'sent' })
})

test('Gmail switched off for the team and the person leaves Outlook alone', async () => {
  const platform = process.env.MEXERICA_PLUGIN_PLATFORM

  process.env.MEXERICA_PLUGIN_PLATFORM = 'true'
  try {
    for (const [subjectKind, subjectId] of [
      ['team', scope.teamId],
      ['user', scope.userId],
    ] as const)
      await pluginStore.create({
        teamId: scope.teamId,
        pluginId: GMAIL_ID,
        instanceId: 'default',
        subjectKind,
        subjectId,
        ...(subjectKind === 'user' ? { ownerUserId: subjectId } : {}),
        declaration: { version: '1.0.0', fingerprint: 'x' },
      })
    const { id } = await signIn(scope, ['read', 'send'])

    expect(await codeOf(service.folders(scope, id))).toBe('ok')
    expect(await send(await write(id))).toMatchObject({ state: 'sent' })
  } finally {
    if (platform === undefined) delete process.env.MEXERICA_PLUGIN_PLATFORM
    else process.env.MEXERICA_PLUGIN_PLATFORM = platform
  }
})

test.each([1, 2])(
  'removing the selected account after part %i stops delivery without switching accounts',
  async (stopAfter) => {
    const first = await signIn(scope, ALL)
    const identity = { id: outlook.state.id, address: outlook.state.address }

    Object.assign(outlook.state, { id: 'ms-second', address: 'second@outlook.com' })
    const second = await signIn(scope, ALL)

    Object.assign(outlook.state, identity)
    const draft = await attach(await write(first.id), 'large.pdf', Buffer.alloc(4 * MB))

    outlook.state.uploaded = async () => {
      if (outlook.state.uploads.length === stopAfter) await service.remove(scope, first.id)
    }
    expect(await codeOf(send(draft))).toBe('mail_send_refused')
    expect(outlook.state.uploads).toHaveLength(stopAfter)
    expect(outlook.drafts.size).toBe(0)
    expect(outlook.state.sent).toHaveLength(0)
    expect(
      microsoft.state.urls.some((url) => url.endsWith('/send') || url.endsWith('/sendMail')),
    ).toBe(false)
    expect((await service.accounts(scope)).map((account) => account.id)).toEqual([second.id])
  },
)

test('a replacement sign-in at the same address cannot send the previous grant’s draft', async () => {
  const first = await signIn(scope, ALL)
  const draft = await attach(await write(first.id), 'large.pdf', Buffer.alloc(4 * MB))

  outlook.state.uploaded = async () => {
    if (outlook.state.uploads.length === 2) await signIn(scope, ALL, first.id)
  }
  expect(await codeOf(send(draft))).toBe('mail_send_refused')
  expect(outlook.state.uploads).toHaveLength(2)
  expect(outlook.state.sent).toHaveLength(0)
  expect(microsoft.state.urls.some((url) => url.endsWith('/send'))).toBe(false)
})

test('removing another account does not interrupt the selected sender', async () => {
  const other = await signIn(scope, ALL)

  Object.assign(outlook.state, { id: 'ms-second', address: 'second@outlook.com' })
  const { id } = await signIn(scope, ALL)
  const draft = await attach(await write(id), 'large.pdf', Buffer.alloc(4 * MB))

  outlook.state.uploaded = async () => {
    if (outlook.state.uploads.length === 1) await service.remove(scope, other.id)
  }
  expect(await send(draft)).toMatchObject({ state: 'sent' })
  expect(outlook.state.sent).toHaveLength(1)
  expect((await service.accounts(scope)).map((account) => account.id)).toEqual([id])
})

test('removal leaves a message that Outlook no longer marks as a draft alone', async () => {
  const { id } = await signIn(scope, ALL)
  const draft = await attach(await write(id), 'large.pdf', Buffer.alloc(4 * MB))

  outlook.state.uploaded = async () => {
    outlook.state.isDraft = false
    await service.remove(scope, id)
  }
  expect(await codeOf(send(draft))).toBe('mail_send_refused')
  expect(outlook.state.asked.some((call) => call.method === 'DELETE')).toBe(false)
  expect(await service.accounts(scope)).toHaveLength(0)
})

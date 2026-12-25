// Gmail through the connection a person already made: whose it is, what is read, and one send. Needs TEST_MONGODB_URI.
import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'
import { composioUserId } from '@/lib/personal-credentials/composio'
import { personalCredentials } from '@/models'

import { ACTIVITY_COLLECTION } from '../plugins/platform/activity'
import { COLLECTION } from '../plugins/platform/store'

import { mailAccounts } from './accounts'
import { connectBody, createDraftBody } from './contract'
import { mailDrafts } from './drafts'
import { activateMail, deactivateMail } from './plugin'
import { createMailService } from './service'
import { createTestGmail, gmailMessage } from './test-gmail'
import { HOST, PASSWORD } from './test-servers'

import type { ActionBody, Draft } from './contract'
import type { MailScope } from './plugin'

const KEY = 'LINEAR_TOKEN_ENCRYPTION_KEY'
const savedKey = process.env[KEY]
const ME = 'ana@gmail.com'
const bia = { name: 'Bia', address: 'bia@example.com' }
const dani = { name: '', address: 'dani@example.com' }
const teams: string[] = []
let gmail: ReturnType<typeof createTestGmail>
let service: ReturnType<typeof createMailService>
let scope: MailScope
let accountId: string

const codeOf = (work: Promise<unknown>) =>
  work.then(
    () => 'ok',
    (error: { code?: string }) => error.code,
  )
const connect = (who: MailScope) => service.connectGmail(who, { address: ME, displayName: 'Ana' })
const link = (who: MailScope, change: object = {}) =>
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
    ...change,
  })
const page = (change: object = {}) =>
  service.messages(scope, accountId, { folder: 'INBOX', ...change })
const act = (messageIds: string[], action: ActionBody['action']) =>
  service.act(scope, accountId, { messageIds, action })
const create = (change: object = {}) =>
  service.createDraft(
    scope,
    createDraftBody.parse({ accountId, to: [bia], subject: 'Plan', text: 'Hello', ...change }),
  )
const write = async (change: object = {}) => (await create(change)).draft
const send = ({ id, revision, digest }: Draft) => service.send(scope, id, { revision, digest })
const only = async () => (await service.drafts(scope))[0]
const rawOf = (index = 0) => Buffer.from(gmail.state.sent[index]!.raw, 'base64url').toString()

async function person(teamId = new ObjectId().toHexString()) {
  const who = { teamId, userId: new ObjectId().toHexString() }

  teams.push(teamId)
  await activateMail(who)

  return who
}

beforeAll(async () => {
  if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
    throw new Error('Use an isolated test database')
  process.env[KEY] = 'a'.repeat(64)
  await connectDb()
})
beforeEach(async () => {
  gmail = createTestGmail(ME)
  service = createMailService(async () => {
    throw new Error('Gmail opens no mail server')
  }, gmail.post)
  scope = await person()
  await link(scope)
  accountId = (await connect(scope)).id
  gmail.state.asked.length = 0
})
afterAll(async () => {
  for (const name of [
    COLLECTION,
    ACTIVITY_COLLECTION,
    'mexerica_mail_accounts',
    'mexerica_mail_drafts',
    'mexerica_mail_draft_files',
    'personal_credentials',
  ])
    await db()
      .collection(name)
      .deleteMany({ teamId: { $in: teams } })
  await closeDb()
  if (savedKey === undefined) delete process.env[KEY]
  else process.env[KEY] = savedKey
})

test('only the address is stored, and every request names the person own connection', async () => {
  const stored = await mailAccounts().findOne({ _id: accountId })

  expect(stored).toMatchObject({ provider: 'gmail', address: ME })
  expect(JSON.stringify(stored)).not.toMatch(/secret|password|ca_/u)
  await page()
  for (const asked of gmail.state.asked)
    expect(asked).toMatchObject({
      connected_account_id: `ca_${scope.userId}`,
      user_id: composioUserId(scope.teamId, scope.userId),
    })
})

test('nobody else is offered, connects or opens the account', async () => {
  const teammate = await person(scope.teamId)
  const elsewhere = { ...scope, teamId: (await person()).teamId }

  await activateMail(elsewhere)
  for (const other of [teammate, elsewhere]) {
    expect(await service.gmailChoices(other)).toEqual({ addresses: [] })
    expect(await codeOf(connect(other))).toBe('mail_gmail_reconnect')
    expect(await codeOf(service.folders(other, accountId))).toBe('mail_not_found')
  }
  expect(gmail.state.asked).toEqual([])
})

test('an address is offered until it is in E-mail', async () => {
  const other = await person()

  await link(other)
  await link(other, { login: 'old@gmail.com', reconnectRequiredAt: new Date() })
  expect(await service.gmailChoices(other)).toEqual({ addresses: [ME] })
  await connect(other)
  expect(await service.gmailChoices(other)).toEqual({ addresses: [] })
})

test('an account that answers for another address is refused', async () => {
  const other = await person()

  await link(other)
  gmail.state.address = 'someone@gmail.com'
  expect(await codeOf(connect(other))).toBe('mail_gmail_reconnect')
  expect(await service.accounts(other)).toEqual([])
})

test('one address is connected in one way only', async () => {
  const body = connectBody.parse({
    address: ME,
    password: PASSWORD,
    imap: { host: HOST, port: 993, security: 'tls' },
    smtp: { host: HOST, port: 465, security: 'tls' },
  })

  expect(await codeOf(service.connect(scope, body))).not.toBe('ok')
  expect(await codeOf(service.update(scope, accountId, { password: 'x' }))).toBe('validation_error')
  expect(await mailAccounts().findOne({ _id: accountId })).toMatchObject({ provider: 'gmail' })
})

test('a connection removed or refused stops the account and asks to connect again', async () => {
  gmail.state.fail = { on: '/labels', status: 401 }
  expect(await codeOf(service.folders(scope, accountId))).toBe('mail_gmail_reconnect')
  gmail.state.fail = undefined
  await personalCredentials().deleteOne({ userId: scope.userId })
  gmail.state.asked.length = 0
  expect(await codeOf(service.folders(scope, accountId))).toBe('mail_gmail_reconnect')
  expect((await service.accounts(scope))[0]).toMatchObject({ status: 'reconnect' })
  expect(gmail.state.asked).toEqual([])
})

test('without network, or with Gmail failing, it says Gmail did not answer', async () => {
  for (const fail of [{ down: 'ECONNREFUSED' }, { down: 'ConnectionClosed' }, { status: 503 }]) {
    gmail.state.fail = { on: '/labels', ...fail }
    expect(await codeOf(service.folders(scope, accountId))).toBe('mail_gmail_unreachable')
  }
  const draft = await write()

  gmail.state.fail = { on: '/profile', down: 'ECONNRESET' }
  expect(await codeOf(send(draft))).toBe('mail_gmail_unreachable')
  expect(await only()).toMatchObject({ state: 'draft', revision: draft.revision })
  expect(gmail.state.sent).toEqual([])
})

test('folders are the ones Gmail shows', async () => {
  const folders = await service.folders(scope, accountId)

  expect(folders.map(({ path }) => path)).toEqual([
    'INBOX',
    'SENT',
    'DRAFT',
    'ALL_MAIL',
    'SPAM',
    'TRASH',
    'Label_1',
  ])
  expect(folders[0]).toMatchObject({ role: 'inbox', unread: 3 })
})

// The app's side of these counts is in apps/desktop/src/mexerica/mail/refresh.test.tsx.
test('a list costs one request per message listed, and opening one costs more', async () => {
  gmail.state.messages = Array.from({ length: 30 }, (_, index) =>
    gmailMessage((index + 1).toString(16), `Subject ${index + 1}.`),
  )
  const spent = async (work: () => Promise<unknown>) => {
    gmail.state.asked.length = 0
    await work()

    return gmail.state.asked.length
  }

  expect(await spent(() => service.folders(scope, accountId))).toBe(2)
  expect(await spent(() => page())).toBe(26)
  expect(await spent(() => service.message(scope, accountId, '1', false))).toBeGreaterThan(0)
})

test('pages follow one another and search is Gmail own', async () => {
  gmail.state.messages = Array.from({ length: 30 }, (_, index) =>
    gmailMessage((index + 1).toString(16), `Subject ${index + 1}.`),
  )
  const first = await page()
  const second = await page({ cursor: first.nextCursor! })

  expect([first.messages.length, second.messages.length]).toEqual([25, 5])
  expect(second.nextCursor).toBeNull()
  expect(first.messages[0]).toMatchObject({
    id: '1',
    accountId,
    from: [{ name: 'Bia, Lead', address: 'bia@example.com' }],
    to: [
      { name: '', address: ME },
      { name: 'Caio', address: 'caio@example.com' },
    ],
    subject: 'Subject 1.',
    date: '2026-12-01T10:00:00.000Z',
    read: false,
    hasAttachments: true,
  })
  expect((await page({ q: 'Subject 30.' })).messages.map(({ id }) => id)).toEqual(['1e'])
})

test('a message is cleaned like any other', async () => {
  gmail.state.messages = [
    gmailMessage(
      'a1',
      'Hi',
      '<p onclick="x()">Oi</p><script>x()</script><img src="cid:logo@x"><img src="https://t.example.com/p.png">',
    ),
  ]
  const message = await service.message(scope, accountId, 'a1', false)

  expect(message.text).toBe('olá')
  expect(message.html).toContain('data:image/png;base64,')
  expect(message.html).not.toMatch(/script|onclick|t\.example\.com/u)
  expect(message.blockedImages).toBe(1)
  expect(message.attachments.map(({ name }) => name)).toEqual(['small.csv', 'plan.pdf'])
  expect(await codeOf(service.message(scope, accountId, '../labels', false))).toBe('mail_not_found')
})

test('a file is downloaded whether Gmail keeps it inside the message or apart', async () => {
  gmail.state.messages = [gmailMessage('a1', 'Hi')]
  const { attachments } = await service.message(scope, accountId, 'a1', false)
  const texts = await Promise.all(
    attachments.map(async ({ id }) =>
      Buffer.from((await service.attachment(scope, accountId, 'a1', id)).bytes).toString(),
    ),
  )

  expect(texts).toEqual(['a,b', 'file bytes'])
  expect(await codeOf(service.attachment(scope, accountId, 'a1', '0'))).toBe('mail_not_found')
})

test('marks change the labels', async () => {
  gmail.state.messages = [gmailMessage('a1', 'One'), gmailMessage('a2', 'Two')]
  await act(['a1'], 'read')
  await act(['a1'], 'star')
  await act(['a2'], 'trash')
  expect(gmail.state.messages.map(({ labelIds }) => labelIds)).toEqual([
    ['INBOX', 'STARRED'],
    ['UNREAD', 'TRASH'],
  ])
})

test('a reply goes out once, in its conversation, with Bcc only for Gmail to read', async () => {
  gmail.state.messages = [gmailMessage('a1', 'Plan')]
  const result = await send(await write({ bcc: [dani], replyTo: 'a1' }))

  expect(result).toMatchObject({ state: 'sent', savedToSent: true })
  expect(gmail.state.sent).toHaveLength(1)
  expect(gmail.state.sent[0]!.threadId).toBe('ffa1')
  expect(rawOf()).toMatch(/^Bcc: dani@example\.com/mu)
  expect(rawOf()).toMatch(/^In-Reply-To: <a1@example\.com>/mu)
  expect(await only()).toBeUndefined()
})

test('a refused message stays a draft', async () => {
  for (const fail of [{ status: 400 }, { status: 403 }, { refuse: 404 }]) {
    gmail.state.fail = { on: '/messages/send', ...fail }
    expect(await codeOf(send((await only()) ?? (await write())))).toBe('mail_send_refused')
    expect(await only()).toMatchObject({ state: 'draft' })
  }
  expect(gmail.state.sent).toEqual([])
})

test('a lost answer is uncertain and is never sent again', async () => {
  const draft = await write()

  gmail.state.fail = { on: '/messages/send', lost: true }
  expect(await send(draft)).toMatchObject({ state: 'uncertain' })
  gmail.state.fail = undefined
  expect(await codeOf(send((await only())!))).not.toBe('ok')
  expect(gmail.state.sent).toHaveLength(1)
})

test('a server error after the request is uncertain', async () => {
  for (const fail of [{ status: 503 }, { refuse: 502 }]) {
    gmail.state.fail = { on: '/messages/send', ...fail }
    expect(await send(await write())).toMatchObject({ state: 'uncertain' })
    await mailDrafts().deleteMany({ teamId: scope.teamId })
  }
})

test('switched off while Gmail had the message, the result is uncertain', async () => {
  gmail.state.taken = async () => {
    await deactivateMail(scope)
  }
  expect(
    await send(await write()).then(
      (sent) => sent.state,
      () => 'threw',
    ),
  ).not.toBe('threw')
  expect(gmail.state.sent).toHaveLength(1)
})

test('a connection that is gone leaves the draft as it was', async () => {
  const draft = await write()

  await personalCredentials().deleteOne({ userId: scope.userId })
  expect(await codeOf(send(draft))).toBe('mail_gmail_reconnect')
  expect(await only()).toMatchObject({ state: 'draft', revision: draft.revision })
  expect(gmail.state.sent).toEqual([])
})

test('switched off with the connection kept, the account list says so without asking Gmail', async () => {
  const connection = await personalCredentials().findOne({ userId: scope.userId })
  let off = ''
  const overlaid = createMailService(
    async () => {
      throw new Error('Gmail opens no mail server')
    },
    gmail.post,
    async ({ accountId: asked }) => asked === off,
  )

  expect((await overlaid.accounts(scope))[0]).not.toHaveProperty('off')
  off = connection!._id.toHexString()
  expect((await overlaid.accounts(scope))[0]).toMatchObject({ status: 'connected', off: true })
  expect(await codeOf(overlaid.folders(scope, accountId))).toBe('mail_gmail_off')
  expect(gmail.state.asked).toEqual([])
})

test('a forwarded message takes every file along, in one conversation of its own', async () => {
  gmail.state.messages.push(gmailMessage('a1', 'Plan'))
  const { draft, leftOut } = await create({ forward: 'a1' })

  expect(leftOut).toEqual([])
  expect(draft.attachments.map(({ name, bytes }) => [name, bytes])).toEqual([
    ['small.csv', 3],
    ['plan.pdf', 10],
  ])
  expect(await send(draft)).toMatchObject({ state: 'sent' })
  expect(gmail.state.sent[0]!.threadId).toBeUndefined()
  expect(rawOf()).toContain('small.csv')
  expect(rawOf()).not.toMatch(/^(?:in-reply-to|references):/imu)
})

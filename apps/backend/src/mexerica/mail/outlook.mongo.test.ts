// Outlook through the connection a person already made: whose it is, what is read, and one send. Needs TEST_MONGODB_URI.
import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'
import { composioUserId } from '@/lib/personal-credentials/composio'
import { personalCredentials } from '@/models'

import { ACTIVITY_COLLECTION } from '../plugins/platform/activity'
import { COLLECTION } from '../plugins/platform/store'

import { mailAccounts } from './accounts'
import { createDraftBody } from './contract'
import { mailDrafts } from './drafts'
import { activateMail, deactivateMail } from './plugin'
import { createMailService } from './service'
import { createTestOutlook, outlookFile, outlookMessage } from './test-outlook'

import type { ActionBody, Draft } from './contract'
import type { MailScope } from './plugin'

const KEY = 'LINEAR_TOKEN_ENCRYPTION_KEY'
const FLAG = 'MEXERICA_MAIL_OUTLOOK'
const saved = { [KEY]: process.env[KEY], [FLAG]: process.env[FLAG] }
const ME = 'ana@outlook.com'
const bia = { name: 'Bia', address: 'bia@example.com' }
const dani = { name: '', address: 'dani@example.com' }
const teams: string[] = []
let outlook: ReturnType<typeof createTestOutlook>
let service: ReturnType<typeof createMailService>
let scope: MailScope
let accountId: string

const codeOf = (work: Promise<unknown>) =>
  work.then(
    () => 'ok',
    (error: { code?: string }) => error.code,
  )
const connect = (who: MailScope) =>
  service.connectPlugin(who, { address: ME, displayName: 'Ana' }, 'outlook')
const link = (who: MailScope, change: object = {}) =>
  personalCredentials().insertOne({
    _id: new ObjectId(),
    userId: who.userId,
    teamId: who.teamId,
    provider: 'outlook',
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
  service.messages(scope, accountId, { folder: 'inbox', ...change })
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
const attach = (draft: Draft, name: string, bytes: Buffer) =>
  service.attach(scope, draft.id, draft.revision, { name, type: 'application/pdf', bytes })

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
  process.env[FLAG] = 'true'
  outlook = createTestOutlook(ME)
  service = createMailService(
    async () => {
      throw new Error('Outlook opens no mail server')
    },
    outlook.post,
    outlook.upload,
  )
  scope = await person()
  await link(scope)
  accountId = (await connect(scope)).id
  outlook.state.asked.length = 0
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
  for (const [name, value] of Object.entries(saved))
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
})

test('only the address is stored, and every request names the person own connection', async () => {
  const stored = await mailAccounts().findOne({ _id: accountId })

  expect(stored).toMatchObject({ provider: 'outlook', address: ME })
  expect(JSON.stringify(stored)).not.toMatch(/secret|password|ca_/u)
  await page()
  for (const asked of outlook.state.asked) {
    expect(asked).toMatchObject({
      connected_account_id: `ca_${scope.userId}`,
      user_id: composioUserId(scope.teamId, scope.userId),
    })
    expect(asked.parameters).toContainEqual({
      name: 'Prefer',
      value: 'IdType="ImmutableId"',
      type: 'header',
    })
  }
})

test('nobody else is offered, connects or opens the account', async () => {
  const teammate = await person(scope.teamId)
  const elsewhere = { ...scope, teamId: (await person()).teamId }

  await activateMail(elsewhere)
  for (const other of [teammate, elsewhere]) {
    expect(await service.choices(other, 'outlook')).toEqual({ addresses: [] })
    expect(await codeOf(connect(other))).toBe('mail_outlook_reconnect')
    expect(await codeOf(service.folders(other, accountId))).toBe('mail_not_found')
  }
  expect(outlook.state.asked).toEqual([])
})

test('a connection of one provider is never offered or used for another', async () => {
  const other = await person()

  await link(other)
  expect(await service.choices(other, 'outlook')).toEqual({ addresses: [ME] })
  expect(await service.choices(other, 'gmail')).toEqual({ addresses: [] })
  expect(
    await codeOf(service.connectPlugin(other, { address: ME, displayName: '' }, 'gmail')),
  ).toBe('mail_gmail_reconnect')
})

test('an account that answers for another address is refused', async () => {
  const other = await person()

  await link(other)
  outlook.state.address = 'someone@outlook.com'
  expect(await codeOf(connect(other))).toBe('mail_outlook_reconnect')
  expect(await service.accounts(other)).toEqual([])
})

test('switched off on the server, a connected account stops at once', async () => {
  const draft = await write()

  outlook.state.asked.length = 0
  process.env[FLAG] = 'false'
  expect(await codeOf(service.choices(scope, 'outlook'))).toBe('mail_outlook_off')
  expect(await codeOf(connect(scope))).toBe('mail_outlook_off')
  expect(await codeOf(service.folders(scope, accountId))).toBe('mail_outlook_off')
  expect(await codeOf(send(draft))).toBe('mail_outlook_off')
  expect(await only()).toMatchObject({ state: 'draft' })
  expect(outlook.state.asked).toEqual([])
})

test('a connection removed or refused asks to connect again; no answer says so', async () => {
  outlook.state.fail = { on: '/$batch', status: 401 }
  expect(await codeOf(service.folders(scope, accountId))).toBe('mail_outlook_reconnect')
  for (const fail of [{ down: 'ECONNREFUSED' }, { status: 503 }]) {
    outlook.state.fail = { on: '/$batch', ...fail }
    expect(await codeOf(service.folders(scope, accountId))).toBe('mail_outlook_unreachable')
  }
  await personalCredentials().deleteOne({ userId: scope.userId })
  outlook.state.asked.length = 0
  expect(await codeOf(service.folders(scope, accountId))).toBe('mail_outlook_reconnect')
  expect((await service.accounts(scope))[0]).toMatchObject({ status: 'reconnect' })
  expect(outlook.state.asked).toEqual([])
})

test('folders are the known ones first, then the person own, each once', async () => {
  const folders = await service.folders(scope, accountId)

  expect(folders.map(({ path, role }) => [path, role])).toEqual([
    ['inbox', 'inbox'],
    ['sentitems', 'sent'],
    ['drafts', 'drafts'],
    ['junkemail', 'junk'],
    ['deleteditems', 'trash'],
    ['id-clients', 'other'],
    ['id-north', 'other'],
  ])
  expect(folders[0]).toMatchObject({ unread: 3 })
})

test('pages follow one another, in the inbox an app asks for before it knows the folders', async () => {
  outlook.state.messages = Array.from({ length: 30 }, (_, index) =>
    outlookMessage(`m${index + 1}`, `Subject ${index + 1}.`),
  )
  const first = await page({ folder: 'INBOX' })
  const second = await page({ cursor: first.nextCursor! })

  expect([first.messages.length, second.messages.length]).toEqual([25, 5])
  expect(second.nextCursor).toBeNull()
  expect(first.messages[0]).toMatchObject({
    id: 'm1',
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
})

test('a search checked here keeps looking until it finds, within a limit', async () => {
  outlook.state.messages = Array.from({ length: 450 }, (_, index) => ({
    ...outlookMessage(`m${index}`, 'Plan'),
    isRead: index !== 150,
  }))
  const found = await page({ q: 'Plan is:unread' })

  expect(found.messages.map(({ id }) => id)).toEqual(['m150'])
  outlook.state.messages[150]!.isRead = true
  outlook.state.asked.length = 0
  const none = await page({ q: 'Plan is:unread' })

  expect(none.messages).toEqual([])
  expect(none.nextCursor).not.toBeNull()
  expect(outlook.state.asked).toHaveLength(3)
})

test('a message is cleaned like any other, and only images count as shown inside', async () => {
  outlook.state.messages = [
    outlookMessage(
      'a1',
      'Hi',
      '<p onclick="x()">Oi</p><script>x()</script><img src="cid:logo@x"><img src="https://t.example.com/p.png">',
    ),
  ]
  const message = await service.message(scope, accountId, 'a1', false)

  expect(message.text).toContain('Oi')
  expect(message.html).toContain('data:image/png;base64,')
  expect(message.html).not.toMatch(/script|onclick|t\.example\.com/u)
  expect(message.blockedImages).toBe(1)
  expect(message.attachments.map(({ name }) => name)).toEqual(['small.csv', 'plan.pdf'])
})

test('a name that is not one of Outlook never reaches the address asked', async () => {
  for (const id of ['../messages', 'a1/attachments', 'a1?x=1', 'a%2f1', ''])
    expect([id, await codeOf(service.message(scope, accountId, id, false))]).toEqual([
      id,
      'mail_not_found',
    ])
  expect(await codeOf(page({ folder: 'inbox/../x' }))).toBe('mail_not_found')
  expect(await codeOf(act(['a1', '../x'], 'read'))).toBe('mail_not_found')
  expect(outlook.state.asked).toEqual([])
})

test('a file is downloaded; one kept elsewhere, or shown inside, is not', async () => {
  const message = outlookMessage('a1', 'Hi')

  message.files.push(
    outlookFile('f3', 'shared.docx', 'application/octet-stream', '', {
      '@odata.type': '#microsoft.graph.referenceAttachment',
      contentBytes: undefined,
    }),
  )
  outlook.state.messages = [message]
  const { file, bytes } = await service.attachment(scope, accountId, 'a1', 'f1')

  expect([file.name, Buffer.from(bytes).toString()]).toEqual(['small.csv', 'a,b'])
  expect(await codeOf(service.attachment(scope, accountId, 'a1', 'f3'))).toBe('mail_file_elsewhere')
  expect(await codeOf(service.attachment(scope, accountId, 'a1', 'f0'))).toBe('mail_not_found')
})

test('marks and moves go together, and a failure is told', async () => {
  outlook.state.messages = Array.from({ length: 25 }, (_, index) =>
    outlookMessage(`m${index}`, 'One'),
  )
  await act(
    outlook.state.messages.map(({ id }) => id),
    'read',
  )
  expect(outlook.state.messages.every(({ isRead }) => isRead)).toBe(true)
  expect(outlook.state.asked).toHaveLength(2)
  await act(['m1'], 'star')
  await act(['m2'], 'trash')
  expect(outlook.state.messages[1]!.flag).toEqual({ flagStatus: 'flagged' })
  expect(outlook.state.messages[2]!.folder).toBe('deleteditems')
  expect(await codeOf(act(['gone'], 'read'))).toBe('mail_not_found')
})

test('a reply goes out once and whole, with its thread and Bcc for Outlook to read', async () => {
  outlook.state.messages = [outlookMessage('a1', 'Plan')]
  const result = await send(await write({ bcc: [dani], replyTo: 'a1' }))
  const [sent] = outlook.state.sent

  expect(result).toMatchObject({ state: 'sent', savedToSent: true })
  expect(outlook.state.sent).toHaveLength(1)
  expect(sent!.mime).toMatch(/^Bcc: dani@example\.com/mu)
  expect(sent!.mime).toMatch(/^In-Reply-To: <a1@example\.com>/mu)
  expect(sent!.mime).toContain('<first@example.com>')
  expect(await only()).toBeUndefined()
})

test('large files go in parts to Microsoft, small ones with the draft, then it is sent', async () => {
  const large = 7 * 1024 * 1024
  const draft = await attach(await write(), 'large.pdf', Buffer.alloc(large, 1))
  const result = await send(await attach(draft, 'small.pdf', Buffer.from('small')))

  expect(result).toMatchObject({ state: 'sent' })
  expect(outlook.state.sent).toHaveLength(1)
  expect(outlook.state.sent[0]!.files).toEqual([
    { name: 'large.pdf', bytes: large },
    { name: 'small.pdf', bytes: 5 },
  ])
  expect(outlook.state.sent[0]!.mime).not.toContain('large.pdf')
  expect(outlook.state.uploads.map(({ bytes }) => bytes).reduce((sum, one) => sum + one, 0)).toBe(
    large,
  )
  expect(outlook.state.uploads.at(-1)!.range).toEndWith(`-${large - 1}/${large}`)
  expect(outlook.drafts.size).toBe(0)
})

test('a file that fails to go up sends nothing and leaves no draft in Outlook', async () => {
  const failures = [
    { uploadOk: false },
    { uploadOk: true, uploadUrl: 'https://outlook.office.com.evil.example/x' },
    { uploadUrl: 'http://outlook.office.com/x' },
  ]

  for (const failure of failures) {
    Object.assign(outlook.state, failure, { uploads: [] })
    const draft = await attach(await write(), 'large.pdf', Buffer.alloc(4 * 1024 * 1024))

    expect(await codeOf(send(draft))).toBe('mail_send_refused')
    expect(outlook.drafts.size).toBe(0)
    if (failure.uploadUrl) expect(outlook.state.uploads).toEqual([])
    await mailDrafts().deleteMany({ teamId: scope.teamId })
  }
  expect(outlook.state.sent).toEqual([])
})

test('switched off while the files went up, nothing is sent and no draft is left', async () => {
  const draft = await attach(await write(), 'large.pdf', Buffer.alloc(4 * 1024 * 1024))

  outlook.state.uploaded = () => deactivateMail(scope)
  expect(await codeOf(send(draft))).not.toBe('ok')
  expect(outlook.state.uploads).not.toEqual([])
  expect(outlook.state.sent).toEqual([])
  expect(outlook.drafts.size).toBe(0)
  await activateMail(scope)
  expect(await only()).toMatchObject({ state: 'draft' })
})

test('a refused message stays a draft', async () => {
  for (const fail of [{ status: 400 }, { status: 403 }, { refuse: 404 }]) {
    outlook.state.fail = { on: '/me/sendMail', ...fail }
    expect(await codeOf(send((await only()) ?? (await write())))).toBe('mail_send_refused')
    expect(await only()).toMatchObject({ state: 'draft' })
  }
  expect(outlook.state.sent).toEqual([])
})

test('a lost answer or a server error is uncertain and is never sent again', async () => {
  const draft = await write()

  outlook.state.fail = { on: '/me/sendMail', lost: true }
  expect(await send(draft)).toMatchObject({ state: 'uncertain' })
  outlook.state.fail = undefined
  expect(await codeOf(send((await only())!))).not.toBe('ok')
  expect(outlook.state.sent).toHaveLength(1)
  await mailDrafts().deleteMany({ teamId: scope.teamId })
  outlook.state.fail = { on: '/me/sendMail', status: 503 }
  expect(await send(await write())).toMatchObject({ state: 'uncertain' })
})

test('switched off while Outlook had the message, the result is still told', async () => {
  outlook.state.taken = async () => {
    await deactivateMail(scope)
  }
  expect(await codeOf(send(await write()))).toBe('ok')
  expect(outlook.state.sent).toHaveLength(1)
})

test('a forwarded message takes its files along and names the one kept elsewhere', async () => {
  const message = outlookMessage('a1', 'Plan')

  message.files.push(
    outlookFile('f3', 'shared.docx', 'application/octet-stream', '', {
      '@odata.type': '#microsoft.graph.referenceAttachment',
    }),
  )
  outlook.state.messages = [message]
  const { draft, leftOut } = await create({ forward: 'a1' })

  expect(leftOut).toEqual(['shared.docx'])
  expect(draft.attachments.map(({ name, bytes }) => [name, bytes])).toEqual([
    ['small.csv', 3],
    ['plan.pdf', 10],
  ])
  expect(await send(draft)).toMatchObject({ state: 'sent' })
  expect(outlook.state.sent[0]!.mime).toContain('small.csv')
  expect(outlook.state.sent[0]!.mime).not.toMatch(/^(?:in-reply-to|references):/imu)
})

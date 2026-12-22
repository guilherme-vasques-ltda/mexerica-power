// Reading a mailbox through the plugin, against a local IMAP server. Needs TEST_MONGODB_URI.
import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'

import { ACTIVITY_COLLECTION } from '../plugins/platform/activity'
import { COLLECTION } from '../plugins/platform/store'

import { LIMITS, connectBody, messagesQuery } from './contract'
import { messageId, searchOf } from './message-view'
import { activateMail, deactivateMail } from './plugin'
import { createMailService } from './service'
import { createTestMailbox, fakeMessage } from './test-mailbox'
import { HOST, PASSWORD, USER, startMailServers } from './test-servers'

import type { MailScope } from './plugin'
import type { TestMailbox } from './test-mailbox'

const KEY = 'LINEAR_TOKEN_ENCRYPTION_KEY'
const savedKey = process.env[KEY]
const many = LIMITS.page + 5
let mailbox: TestMailbox
let servers: Awaited<ReturnType<typeof startMailServers>>
let service: ReturnType<typeof createMailService>
let scope: MailScope
let id: string

const folder = (attributes: string, validity: number) => ({ attributes, validity, messages: [] })
const query = (value: object = {}) => messagesQuery.parse(value)
const codeOf = (work: Promise<unknown>) =>
  work.then(
    () => 'ok',
    (error: { code?: string }) => error.code,
  )
const inbox = () => mailbox.folders.INBOX!.messages
const at = (uid: number, validity = '7', path = 'INBOX') =>
  messageId({ folder: path, validity, uid })

beforeAll(async () => {
  if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
    throw new Error('Use an isolated test database')
  process.env[KEY] = 'a'.repeat(64)
  await connectDb()
  mailbox = createTestMailbox({
    INBOX: folder(String.raw`\HasNoChildren`, 7),
    Sent: folder(String.raw`\Sent`, 1),
    Bin: folder(String.raw`\Trash`, 1),
    Everything: folder(String.raw`\All`, 1),
    Labels: folder(String.raw`\Noselect`, 1),
  })
  servers = await startMailServers(mailbox)
  service = createMailService(servers.dial)
  scope = { teamId: new ObjectId().toHexString(), userId: new ObjectId().toHexString() }
  await activateMail(scope)
  const body = connectBody.parse({
    address: USER,
    password: PASSWORD,
    imap: { host: HOST, port: 993, security: 'tls' },
    smtp: { host: HOST, port: 465, security: 'tls' },
  })

  id = (await service.connect(scope, body)).id
})
beforeEach(async () => {
  await activateMail(scope)
  for (const each of Object.values(mailbox.folders)) each.messages.length = 0
  mailbox.folders.INBOX!.validity = 7
  for (let uid = 1; uid <= many; uid++) inbox().push(fakeMessage(uid, `Subject ${uid}`))
  mailbox.log.length = 0
})
afterAll(async () => {
  servers.close()
  for (const name of [COLLECTION, ACTIVITY_COLLECTION, 'mexerica_mail_accounts'])
    await db().collection(name).deleteMany({ teamId: scope.teamId })
  await closeDb()
  if (savedKey === undefined) delete process.env[KEY]
  else process.env[KEY] = savedKey
})

test('folders say what they are for and how much is unread', async () => {
  const folders = await service.folders(scope, id)

  expect(folders.find(({ role }) => role === 'inbox')).toEqual({
    path: 'INBOX',
    name: 'INBOX',
    role: 'inbox',
    unread: many,
  })
  expect(folders.map(({ path, role }) => [path, role])).toEqual(
    expect.arrayContaining([
      ['Sent', 'sent'],
      ['Bin', 'trash'],
      ['Everything', 'archive'],
    ]),
  )
  expect(folders.some(({ path }) => path === 'Labels')).toBe(false)
})

test('pages run from newest to oldest without repeating, and restart when the mailbox is rebuilt', async () => {
  const first = await service.messages(scope, id, query())

  expect(first.messages).toHaveLength(LIMITS.page)
  expect(first.messages[0]).toMatchObject({
    subject: `Subject ${many}`,
    from: [{ name: 'bia', address: 'bia@example.com' }],
    read: false,
    hasAttachments: true,
  })
  const second = await service.messages(scope, id, query({ cursor: first.nextCursor }))

  expect(second.messages.map(({ subject }) => subject)).toEqual(
    [5, 4, 3, 2, 1].map((uid) => `Subject ${uid}`),
  )
  expect(second.nextCursor).toBeNull()
  mailbox.folders.INBOX!.validity = 8
  const again = await service.messages(scope, id, query({ cursor: first.nextCursor }))

  expect(again.messages[0]?.subject).toBe(`Subject ${many}`)
})

test('search asks the server and shows only what it found', async () => {
  const { messages } = await service.messages(scope, id, query({ q: '"Subject 12"' }))

  expect(messages.map(({ subject }) => subject)).toEqual(['Subject 12'])
  expect(searchOf('from:bia is:unread subject:"two words" plan b')).toEqual({
    from: 'bia',
    seen: false,
    subject: 'two words',
    text: 'plan b',
  })
  expect(searchOf(' ')).toEqual({ all: true })
})

test('search knows Cc, read, and dates by the day', async () => {
  const day = (text: string) => new Date(`${text}T00:00:00.000Z`)

  expect(searchOf('cc:caio is:read after:2026/12/01 before:2026-12-24 plan')).toEqual({
    cc: 'caio',
    seen: true,
    since: day('2026-12-01'),
    before: day('2026-12-24'),
    text: 'plan',
  })
  const { since } = searchOf('newer_than:7d') as { since: Date }
  const days = (Date.now() - since.getTime()) / 86_400_000

  expect(since.toISOString()).toEndWith('T00:00:00.000Z')
  expect(days >= 7 && days < 8.01).toBe(true)
  // A filter still being typed changes nothing, and a word with a colon stays a word.
  expect(searchOf('from: cc:""')).toEqual({ all: true })
  expect(searchOf('10:30 https://example.com "has:attachment"')).toEqual({
    text: '10:30 https://example.com has:attachment',
  })
  await service.messages(
    scope,
    id,
    query({ q: 'cc:caio is:read after:2026/12/01 before:2026/12/24' }),
  )
  const asked = mailbox.log.findLast((line) => line.includes('SEARCH'))

  for (const part of ['CC caio', 'SEEN', 'SINCE 01-Dec-2026', 'BEFORE 24-Dec-2026'])
    expect(asked).toContain(part)
})

test('a search the server cannot do is refused before asking it', async () => {
  mailbox.log.length = 0
  for (const q of [
    'has:attachment',
    'plan HAS:attachment',
    '-from:bia',
    'in:"all mail"',
    'is:important',
    'is:constructor',
    'is:__proto__',
    'before:yesterday',
    'after:2026/02/31',
    'newer_than:7',
  ])
    expect(await codeOf(service.messages(scope, id, query({ q })))).toBe('mail_search_unsupported')
  expect(mailbox.log.some((line) => line.includes('SEARCH'))).toBe(false)
})

test('opening a message shows it clean and leaves it unread', async () => {
  inbox().push(
    fakeMessage(200, 'Report', {
      text: 'olá',
      html: '<p onclick="x()">olá</p><img src="cid:logo@x"><img src="https://t.example/a.png"><script>x()</script>',
    }),
  )
  const message = await service.message(scope, id, at(200), false)

  expect(message).toMatchObject({ text: 'olá', blockedImages: 1, truncated: false, read: false })
  expect(message.html).toBe('<p>olá</p><img src="data:image/png;base64,aW1hZ2U=" />')
  expect(message.attachments).toEqual([
    { id: '4', name: 'plan.pdf', type: 'application/pdf', bytes: expect.any(Number) },
  ])
  expect((await service.message(scope, id, at(200), true)).html).toContain('https://t.example')
  expect(inbox().at(-1)?.flags.size).toBe(0)
  expect(mailbox.log.some((line) => /STORE|^SELECT/u.test(line))).toBe(false)
})

test('a message with no plain text still gives its words', async () => {
  const only = fakeMessage(200, 'Report', { html: '<p>first</p><p>second</p>' })

  only.structure = only.structure.replace('("TEXT" "PLAIN"', '("TEXT" "CALENDAR"')
  inbox().push(only)
  expect(await service.message(scope, id, at(200), false)).toMatchObject({
    text: 'first\nsecond',
    html: '<p>first</p><p>second</p>',
  })
})

test('an attachment comes whole, and only a real one', async () => {
  const { file, bytes } = await service.attachment(scope, id, at(3), '4')

  expect(file.name).toBe('plan.pdf')
  expect(bytes.toString()).toBe('file bytes')
  for (const part of ['1', '3', '9', 'HEADER'])
    expect(await codeOf(service.attachment(scope, id, at(3), part))).toBe('mail_not_found')
})

test('the largest attachment still fits the limits of the connection', async () => {
  const largest = fakeMessage(200, 'Large')
  const body = Buffer.alloc(LIMITS.downloadBytes, 7).toString('base64')
  const small = largest.parts['4']!.body

  largest.parts['4']!.body = body
  largest.structure = largest.structure.replace(
    `"BASE64" ${small.length} NIL ("ATTACHMENT"`,
    `"BASE64" ${body.length} NIL ("ATTACHMENT"`,
  )
  inbox().push(largest)
  const { bytes } = await service.attachment(scope, id, at(200), '4')

  expect(bytes).toHaveLength(LIMITS.downloadBytes)
}, 60_000)

test('a made-up, old or missing message is not found', async () => {
  for (const wrong of ['x', at(3, '6'), at(999), at(3, '7', 'Nowhere')])
    expect(await codeOf(service.message(scope, id, wrong, false))).toBe('mail_not_found')
})

test('marks, archives and moves to the trash only what was selected', async () => {
  const act = (action: 'read' | 'unread' | 'star' | 'archive' | 'trash', ...uids: number[]) =>
    service.act(scope, id, { messageIds: uids.map((uid) => at(uid)), action })

  await act('read', 1, 2)
  await act('star', 2)
  await act('unread', 1)
  expect(inbox().map(({ flags }) => [...flags])).toEqual([
    [],
    [String.raw`\Seen`, String.raw`\Flagged`],
    ...Array.from({ length: many - 2 }, () => []),
  ])
  await act('archive', 3)
  await act('trash', 4, 5)
  expect(mailbox.folders.Everything!.messages.map(({ uid }) => uid)).toEqual([3])
  expect(mailbox.folders.Bin!.messages.map(({ uid }) => uid)).toEqual([4, 5])
  expect(inbox()).toHaveLength(many - 3)
})

test('a message marked as deleted elsewhere stays, whatever the server can do', async () => {
  const usual = mailbox.capabilities
  const uids = () => inbox().map(({ uid }) => uid)
  const all = uids()
  const moved = () => mailbox.folders.Everything!.messages.map(({ uid }) => uid)

  inbox()[9]!.flags.add(String.raw`\Deleted`)
  try {
    mailbox.capabilities = 'IMAP4rev1 SPECIAL-USE'
    const plain = createMailService(servers.dial)

    for (const action of ['archive', 'trash'] as const)
      expect(await codeOf(plain.act(scope, id, { messageIds: [at(3)], action }))).toBe(
        'mail_move_unsupported',
      )
    expect(uids()).toEqual(all)
    expect(moved()).toEqual([])
    expect(inbox()[2]!.flags.size).toBe(0)
    await plain.act(scope, id, { messageIds: [at(3)], action: 'star' })
    expect([...inbox()[2]!.flags]).toEqual([String.raw`\Flagged`])

    mailbox.capabilities = 'IMAP4rev1 UIDPLUS SPECIAL-USE'
    await createMailService(servers.dial).act(scope, id, {
      messageIds: [at(3)],
      action: 'archive',
    })
    expect(uids()).toEqual(all.filter((uid) => uid !== 3))
    expect(moved()).toEqual([3])
  } finally {
    mailbox.capabilities = usual
  }
})

test('nobody else reads or changes the mailbox, and switched off nobody does', async () => {
  const other = { ...scope, userId: new ObjectId().toHexString() }
  const each = (who: MailScope) => [
    service.folders(who, id),
    service.messages(who, id, query()),
    service.message(who, id, at(1), false),
    service.attachment(who, id, at(1), '4'),
    service.act(who, id, { messageIds: [at(1)], action: 'trash' }),
  ]

  await activateMail(other)
  expect(await Promise.all(each(other).map(codeOf))).toEqual(Array(5).fill('mail_not_found'))
  await deactivateMail(scope)
  expect(await Promise.all(each(scope).map(codeOf))).toEqual(Array(5).fill('mail_inactive'))
  expect(mailbox.log).toEqual([])
  expect(inbox()).toHaveLength(many)
})

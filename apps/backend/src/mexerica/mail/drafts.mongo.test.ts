// Writing and sending: one exact version, once, and an honest answer when nobody knows. Needs TEST_MONGODB_URI.
import { afterAll, beforeAll, beforeEach, expect, spyOn, test } from 'bun:test'
import { Collection, ObjectId } from 'mongodb'

import { config } from '@/config'
import { rewrapByokSecrets } from '@/lib/byos/rewrap'
import { closeDb, connectDb, db } from '@/lib/db'

import { ACTIVITY_COLLECTION } from '../plugins/platform/activity'
import { COLLECTION } from '../plugins/platform/store'
import { MAIL_TEAM_DATA } from '../team-data/mail-data'

import { LIMITS, connectBody, createDraftBody } from './contract'
import { removeMailOnDeparture } from './departures'
import { claimForSending, dropUntouched, getDraft, mailDraftFiles, mailDrafts } from './drafts'
import { messageId } from './message-view'
import { activateMail, deactivateMail } from './plugin'
import { createMailService } from './service'
import { createTestMailbox, fakeMessage } from './test-mailbox'
import { HOST, PASSWORD, USER, startMailServers } from './test-servers'

import type { Draft } from './contract'
import type { MailScope } from './plugin'
import type { TestMailbox } from './test-mailbox'

const KEY = 'LINEAR_TOKEN_ENCRYPTION_KEY'
const savedKey = process.env[KEY]
const file = { name: 'plan.txt', type: 'text/plain', bytes: Buffer.from('the plan') }
const bia = { name: 'Bia', address: 'bia@example.com' }
const caio = { name: '', address: 'caio@example.com' }
const dani = { name: '', address: 'dani@example.com' }
const teams: string[] = []
let mailbox: TestMailbox
let servers: Awaited<ReturnType<typeof startMailServers>>
let service: ReturnType<typeof createMailService>
let scope: MailScope
let accountId: string

const codeOf = (work: Promise<unknown>) =>
  work.then(
    () => 'ok',
    (error: { code?: string }) => error.code,
  )
const yes = ({ revision, digest }: Draft) => ({ revision, digest })
const create = (change: object = {}, who = scope) =>
  service.createDraft(
    who,
    createDraftBody.parse({ accountId, to: [bia], subject: 'Plan', text: 'Hello', ...change }),
  )
const write = async (change: object = {}, who = scope) => (await create(change, who)).draft
const only = async (who = scope) => (await service.drafts(who))[0]
const folder = (attributes: string) => ({ attributes, validity: 7, messages: [] })

async function person(teamId = new ObjectId().toHexString()) {
  const who = { teamId, userId: new ObjectId().toHexString() }

  teams.push(teamId)
  await activateMail(who)
  const account = await service.connect(
    who,
    connectBody.parse({
      address: USER,
      displayName: 'Ana',
      password: PASSWORD,
      imap: { host: HOST, port: 993, security: 'tls' },
      smtp: { host: HOST, port: 465, security: 'tls' },
    }),
  )

  return { who, account: account.id }
}

beforeAll(async () => {
  if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
    throw new Error('Use an isolated test database')
  process.env[KEY] = 'a'.repeat(64)
  await connectDb()
  mailbox = createTestMailbox({
    INBOX: folder(String.raw`\HasNoChildren`),
    Sent: folder(String.raw`\Sent`),
  })
  servers = await startMailServers(mailbox)
  service = createMailService(servers.dial)
})
beforeEach(async () => {
  servers.received.length = 0
  servers.sending.mode = 'accept'
  servers.sending.taken = async () => {}
  mailbox.kept.length = 0
  mailbox.folders.INBOX!.messages.length = 0
  const { who, account } = await person()

  scope = who
  accountId = account
})
afterAll(async () => {
  servers.close()
  for (const name of [
    COLLECTION,
    ACTIVITY_COLLECTION,
    'mexerica_mail_accounts',
    'mexerica_mail_drafts',
    'mexerica_mail_draft_files',
  ])
    await db()
      .collection(name)
      .deleteMany({ teamId: { $in: teams } })
  await closeDb()
  if (savedKey === undefined) delete process.env[KEY]
  else process.env[KEY] = savedKey
})

test('sends the confirmed reply once, keeps a copy and leaves nothing behind', async () => {
  mailbox.folders.INBOX!.messages.push(
    fakeMessage(5, 'Plan', { references: '<first@example.com>' }),
  )
  const replyTo = messageId({ folder: 'INBOX', validity: '7', uid: 5 })
  const written = await write({ cc: [caio], bcc: [dani], text: 'Olá', replyTo })
  const draft = await service.attach(scope, written.id, written.revision, file)

  expect(draft).toMatchObject({ isReply: true, state: 'draft', attachments: [{ bytes: 8 }] })
  expect(await service.send(scope, draft.id, yes(draft))).toEqual({
    state: 'sent',
    rejected: [],
    savedToSent: true,
  })
  expect(servers.received).toHaveLength(1)
  const [{ to, raw }] = servers.received as [{ to: string[]; raw: string }]

  expect(to).toEqual([bia.address, caio.address, dani.address])
  expect(raw).toMatch(/^From: Ana <ana@example\.com>/mu)
  expect(raw).toMatch(/^In-Reply-To: <5@example\.com>/mu)
  expect(raw).toMatch(/^References: <first@example\.com>\s+<5@example\.com>/mu)
  expect(raw).toContain('plan.txt')
  expect(raw).not.toMatch(/dani|^bcc:/imu)
  expect(mailbox.kept).toMatchObject([{ folder: 'Sent' }])
  expect(mailbox.kept[0]!.raw).not.toContain('dani')
  expect([...mailbox.folders.INBOX!.messages[0]!.flags]).toEqual([String.raw`\Answered`])
  expect(await service.drafts(scope)).toEqual([])
  expect(await mailDraftFiles().countDocuments({ draftId: draft.id })).toBe(0)
  expect(await codeOf(service.send(scope, draft.id, yes(draft)))).toBe('mail_not_found')
})

test('an IMAP account reads, marks and sends through its own servers and nothing else', async () => {
  const asked: string[] = []
  const elsewhere = (name: string) => async () => {
    asked.push(name)
    throw new Error(`${name} must not be called`)
  }
  const web = spyOn(globalThis, 'fetch').mockImplementation(elsewhere('web') as never)
  const own = createMailService(
    servers.dial,
    elsewhere('Mexerica Plugins'),
    undefined,
    { fetch: elsewhere('provider') },
    elsewhere('upload'),
  )

  try {
    mailbox.folders.INBOX!.messages.push(fakeMessage(5, 'Plan'))
    expect((await own.folders(scope, accountId)).map(({ role }) => role)).toEqual(['inbox', 'sent'])
    const { messages } = await own.messages(scope, accountId, { folder: 'INBOX' })

    expect(messages).toHaveLength(1)
    await own.act(scope, accountId, { messageIds: [messages[0]!.id], action: 'read' })
    const { draft } = await own.createDraft(
      scope,
      createDraftBody.parse({ accountId, to: [bia], subject: 'Plan', text: 'Hello' }),
    )

    expect(await own.send(scope, draft.id, yes(draft))).toMatchObject({ state: 'sent' })
    await own.remove(scope, accountId)
    expect([servers.received.length, asked]).toEqual([1, []])
  } finally {
    web.mockRestore()
  }
})

test('a yes covers one exact version: any later change needs another', async () => {
  const draft = await service.attach(scope, (await write()).id, 1, file)
  const { id: _id, attachments, state: _s, digest: _d, updatedAt: _u, isReply: _r, ...body } = draft
  const seen = new Set([draft.digest])
  let now = draft

  for (const change of [
    { to: [caio] },
    { cc: [caio] },
    { bcc: [dani] },
    { subject: 'Other' },
    { text: 'Other' },
  ]) {
    const old = yes(now)

    now = await service.updateDraft(scope, draft.id, { ...body, ...change, revision: now.revision })
    expect(await codeOf(service.send(scope, draft.id, old))).toBe('mail_draft_changed')
    expect(await codeOf(service.send(scope, draft.id, { ...old, revision: now.revision }))).toBe(
      'mail_draft_changed',
    )
    seen.add(now.digest)
  }
  const detached = await service.detach(scope, draft.id, now.revision, attachments[0]!.id)

  expect(await codeOf(service.send(scope, draft.id, yes(now)))).toBe('mail_draft_changed')
  seen.add(detached.digest)
  await service.update(scope, accountId, { displayName: 'Someone else' })
  expect(await codeOf(service.send(scope, draft.id, yes(detached)))).toBe('mail_draft_changed')
  seen.add((await only())!.digest)
  expect(seen.size).toBe(8)
  expect(servers.received).toEqual([])
})

test('two clicks send one message', async () => {
  const draft = await write()
  const answers = await Promise.all(
    [1, 2, 3].map(() => codeOf(service.send(scope, draft.id, yes(draft)))),
  )

  expect(answers.filter((answer) => answer === 'ok')).toHaveLength(1)
  expect(servers.received).toHaveLength(1)
})

test('a refused message was not sent and the draft is as it was', async () => {
  const draft = await write()

  servers.sending.mode = 'refuse'
  expect(await codeOf(service.send(scope, draft.id, yes(draft)))).toBe('mail_send_refused')
  expect(await only()).toMatchObject({ state: 'draft', digest: draft.digest })
  expect(await codeOf(service.send(scope, (await write({ to: [] })).id, yes(draft)))).toBe(
    'mail_draft_changed',
  )
  const nobody = await write({ to: [] })

  expect(await codeOf(service.send(scope, nobody.id, yes(nobody)))).toBe('validation_error')
})

test('a connection lost after the message left is uncertain and never sent again on its own', async () => {
  const draft = await write()

  servers.sending.mode = 'hang up'
  expect(await service.send(scope, draft.id, yes(draft))).toMatchObject({
    state: 'uncertain',
    draft: { id: draft.id, state: 'uncertain' },
  })
  servers.sending.mode = 'accept'
  expect(await codeOf(service.send(scope, draft.id, yes(draft)))).toBe('mail_draft_changed')
  expect(servers.received).toHaveLength(1)
  const again = await service.reopenDraft(scope, draft.id, draft.revision)

  expect(again).toMatchObject({ state: 'draft', revision: draft.revision + 1 })
  expect(await codeOf(service.send(scope, draft.id, yes(draft)))).toBe('mail_draft_changed')
  expect(servers.received).toHaveLength(1)
})

test('the database failing right after the message left never sends it twice', async () => {
  const draft = await write()

  servers.sending.taken = closeDb
  expect(await service.send(scope, draft.id, yes(draft))).toMatchObject({ state: 'sent' })
  await connectDb()
  servers.sending.taken = async () => {}
  expect((await only())?.state).toBe('sending')
  expect(await codeOf(service.send(scope, draft.id, yes(draft)))).toBe('mail_draft_changed')
  expect(await codeOf(service.removeDraft(scope, draft.id))).toBe('mail_draft_changed')
  // Nobody finished recording it: after a while it says so, and only the person decides.
  await mailDrafts().updateOne({ _id: draft.id }, { $set: { sendingSince: new Date(0) } })
  expect((await only())?.state).toBe('uncertain')
  expect(await codeOf(service.send(scope, draft.id, yes(draft)))).toBe('mail_draft_changed')
  expect(servers.received).toHaveLength(1)
  expect((await service.reopenDraft(scope, draft.id, draft.revision)).state).toBe('draft')
})

test.each(['draft', 'sending'] as const)(
  'a late confirmation keeps the reopened draft and its attachments in state %s',
  async (state) => {
    const written = await write()
    const draft = await service.attach(scope, written.id, written.revision, file)

    servers.sending.taken = async () => {
      await mailDrafts().updateOne({ _id: draft.id }, { $set: { sendingSince: new Date(0) } })
      const again = await service.reopenDraft(scope, draft.id, draft.revision)

      await service.attach(scope, again.id, again.revision, { ...file, name: 'new.txt' })
      if (state === 'sending') await claimForSending(await getDraft(scope, draft.id))
    }
    expect(await service.send(scope, draft.id, yes(draft))).toMatchObject({ state: 'sent' })
    expect(await only()).toMatchObject({
      revision: draft.revision + 2,
      state,
      attachments: [draft.attachments[0], { name: 'new.txt' }],
    })
    expect(await mailDraftFiles().countDocuments({ draftId: draft.id })).toBe(2)
    expect(servers.received).toHaveLength(1)
  },
)

test('discarding a draft cannot remove it once another request takes it for sending', async () => {
  const written = await write()
  const draft = await service.attach(scope, written.id, written.revision, file)
  const row = await getDraft(scope, draft.id)
  const draftRows = db().collection(mailDrafts().collectionName)
  const deleteOne = draftRows.deleteOne.bind(draftRows)
  const discard = spyOn(Collection.prototype, 'deleteOne').mockImplementationOnce(
    async (...args) => {
      await claimForSending(row)

      return deleteOne(...args)
    },
  )

  try {
    expect(await codeOf(service.removeDraft(scope, draft.id))).toBe('mail_draft_changed')
    expect(await only()).toMatchObject({ state: 'sending', revision: draft.revision })
    expect(await mailDraftFiles().countDocuments({ draftId: draft.id })).toBe(1)
  } finally {
    discard.mockRestore()
  }
})

test('switched off after the message left, the answer says it may have gone out', async () => {
  const draft = await write()

  servers.sending.mode = 'stay silent'
  servers.sending.taken = async () => {
    await deactivateMail(scope)
  }
  expect(await service.send(scope, draft.id, yes(draft))).toMatchObject({
    state: 'uncertain',
    draft: { state: 'uncertain' },
  })
  await activateMail(scope)
  expect((await only())?.state).toBe('uncertain')
  expect(servers.received).toHaveLength(1)
})

test('switched off before the message left, nothing goes out and the draft stays', async () => {
  const draft = await write()
  const before = servers.signIns.length

  servers.sending.mode = 'never sign in'
  const sending = codeOf(service.send(scope, draft.id, yes(draft)))

  while (servers.signIns.length === before) await Bun.sleep(10)
  await deactivateMail(scope)
  expect(await sending).toBe('mail_inactive')
  await activateMail(scope)
  expect((await only())?.state).toBe('draft')
  expect(servers.received).toEqual([])
})

test("nobody else reads, changes or sends a person's draft", async () => {
  const draft = await write()
  const { who: teammate, account } = await person(scope.teamId)
  const change = { accountId: account, to: [], cc: [], bcc: [], subject: '', text: '', revision: 1 }

  expect(await service.drafts(teammate)).toEqual([])
  const answers = await Promise.all(
    [
      service.updateDraft(teammate, draft.id, change),
      service.attach(teammate, draft.id, 1, file),
      service.detach(teammate, draft.id, 1, 'x'),
      service.reopenDraft(teammate, draft.id, 1),
      service.send(teammate, draft.id, yes(draft)),
      service.removeDraft(teammate, draft.id),
      write({}, teammate),
    ].map(codeOf),
  )

  expect(answers).toEqual(Array(7).fill('mail_not_found'))
  expect(await only()).toEqual(draft)
  expect(servers.received).toEqual([])
})

test('what is written is sealed, and files stay within the limits', async () => {
  const draft = await service.attach(scope, (await write({ text: 'private words' })).id, 1, file)
  const stored = JSON.stringify([
    await mailDrafts().findOne({ _id: draft.id }),
    await mailDraftFiles().findOne({ draftId: draft.id }),
  ])

  expect(stored).not.toMatch(/private words|bia@|plan\.txt|the plan/u)
  const big = { ...file, bytes: Buffer.alloc(LIMITS.attachmentBytes) }

  expect(
    await codeOf(
      service.attach(scope, draft.id, 2, { ...file, bytes: Buffer.alloc(big.bytes.length + 1) }),
    ),
  ).toBe('mail_too_large')
  await service.attach(scope, draft.id, 2, big)
  await service.attach(scope, draft.id, 3, big)
  expect(await codeOf(service.attach(scope, draft.id, 4, big))).toBe('mail_too_large')
  expect(await codeOf(service.attach(scope, draft.id, 1, file))).toBe('mail_draft_changed')
  expect(await mailDraftFiles().countDocuments({ draftId: draft.id })).toBe(3)
  await service.removeDraft(scope, draft.id)
  expect(await mailDraftFiles().countDocuments({ draftId: draft.id })).toBe(0)
})

test('the files of all the drafts together have a limit, also for two at once', async () => {
  const [first, second] = await Promise.all([write(), write()])
  const attach = ({ id, revision }: Draft) => service.attach(scope, id, revision, file)
  const filler = {
    _id: `filler-${scope.userId}`,
    teamId: scope.teamId,
    ownerUserId: scope.userId,
    draftId: 'another',
    bytes: LIMITS.draftFilesBytes - file.bytes.length,
    content: (await mailDrafts().findOne({ _id: first.id }))!.content,
  }

  await mailDraftFiles().insertOne(filler)
  const kept = await attach(first)

  expect(await codeOf(attach(second))).toBe('mail_draft_space')
  expect(await mailDraftFiles().countDocuments({ draftId: second.id })).toBe(0)
  const freed = await service.detach(scope, kept.id, kept.revision, kept.attachments[0]!.id)
  const both = await Promise.all([freed, second].map((draft) => codeOf(attach(draft))))

  expect(both).toContain('mail_draft_space')
  await mailDraftFiles().deleteOne({ _id: filler._id })
  const { who, account } = await person(scope.teamId)

  await mailDraftFiles().insertOne({ ...filler, bytes: LIMITS.draftFilesBytes })
  const theirs = await write({ accountId: account }, who)

  expect(await codeOf(service.attach(who, theirs.id, 1, file))).toBe('ok')
})

test('a forwarded message takes its files along and starts no reply', async () => {
  mailbox.folders.INBOX!.messages.push(fakeMessage(5, 'Plan'))
  const forward = messageId({ folder: 'INBOX', validity: '7', uid: 5 })
  const { draft, leftOut } = await create({
    to: [caio],
    bcc: [dani],
    subject: 'Fwd: Plan',
    forward,
  })

  expect(leftOut).toEqual([])
  expect(draft).toMatchObject({
    isReply: false,
    attachments: [{ name: 'plan.pdf', type: 'application/pdf', bytes: 10 }],
  })
  expect(await only()).toEqual(draft)
  expect(await service.send(scope, draft.id, yes(draft))).toMatchObject({ state: 'sent' })
  const [{ to, raw }] = servers.received as [{ to: string[]; raw: string }]

  expect(to).toEqual([caio.address, dani.address])
  expect(raw).toContain('plan.pdf')
  expect(raw).toContain(Buffer.from('file bytes').toString('base64'))
  expect(raw).not.toMatch(/dani|^(?:bcc|in-reply-to|references):/imu)
  expect(mailbox.folders.INBOX!.messages[0]!.flags.size).toBe(0)
})

test('what cannot be forwarded whole is named, refused or not found, and leaves no draft', async () => {
  const large = fakeMessage(6, 'Large')
  const body = Buffer.alloc(LIMITS.attachmentBytes + 57, 7).toString('base64')

  large.structure = large.structure.replace(
    `"BASE64" ${large.parts['4']!.body.length} NIL ("ATTACHMENT"`,
    `"BASE64" ${body.length} NIL ("ATTACHMENT"`,
  )
  large.parts['4']!.body = body
  mailbox.folders.INBOX!.messages.push(fakeMessage(5, 'Plan'), large)
  const at = (uid: number) => messageId({ folder: 'INBOX', validity: '7', uid })
  const { draft, leftOut } = await create({ forward: at(6) })

  expect(leftOut).toEqual(['plan.pdf'])
  expect(draft.attachments).toEqual([])
  await service.removeDraft(scope, draft.id)

  expect(await codeOf(create({ forward: at(9) }))).toBe('mail_not_found')
  const { who, account } = await person(scope.teamId)

  expect(await codeOf(create({ forward: at(5) }, who))).toBe('mail_not_found')
  const id = new ObjectId().toHexString()

  await mailDraftFiles().insertOne({
    _id: id,
    teamId: scope.teamId,
    ownerUserId: scope.userId,
    draftId: 'other',
    bytes: LIMITS.draftFilesBytes,
    content: {} as never,
  })
  expect(await codeOf(create({ forward: at(5) }))).toBe('mail_draft_space')
  expect(await codeOf(create({ accountId: account, forward: at(5) }, who))).toBe('ok')
  expect(await service.drafts(scope)).toEqual([])
  expect(await mailDraftFiles().countDocuments({ ownerUserId: scope.userId })).toBe(1)
  expect(
    createDraftBody.safeParse({ accountId: crypto.randomUUID(), replyTo: 'a', forward: 'b' })
      .success,
  ).toBe(false)
})

test('a failed copy removes its draft, unless it was edited or sent meanwhile', async () => {
  const start = async () => {
    const { id } = await write()

    return (await mailDrafts().findOne({ _id: id }))!
  }
  const left = async (id: string) => !!(await mailDrafts().findOne({ _id: id }))
  const [untouched, edited, sent] = [await start(), await start(), await start()]

  await service.attach(scope, edited._id, 1, file)
  await mailDrafts().updateOne({ _id: sent._id }, { $set: { state: 'uncertain' } })
  for (const row of [untouched, edited, sent]) await dropUntouched(row)
  expect([await left(untouched._id), await left(edited._id), await left(sent._id)]).toEqual([
    false,
    true,
    true,
  ])
  expect(await mailDraftFiles().countDocuments({ draftId: edited._id })).toBe(1)
})

test('drafts wait while switched off and after their account is removed', async () => {
  const draft = await write()

  await deactivateMail(scope)
  expect(await codeOf(service.drafts(scope))).toBe('mail_inactive')
  await activateMail(scope)
  expect(await only()).toEqual(draft)
  await service.remove(scope, accountId)
  expect(await codeOf(service.send(scope, draft.id, yes(draft)))).toBe('mail_not_found')
  expect((await only())?.text).toBe('Hello')
})

test('drafts and files go with the person, the team and the departure, and survive a key rotation', async () => {
  const left = async (who: MailScope) =>
    (await mailDrafts().countDocuments({ ownerUserId: who.userId })) +
    (await mailDraftFiles().countDocuments({ ownerUserId: who.userId }))
  const make = async () => {
    const { who, account } = await person()
    const draft = await write({ accountId: account }, who)

    await service.attach(who, draft.id, 1, file)

    return who
  }
  const [one, two, three] = [await make(), await make(), await make()]

  process.env[`${KEY}_PREVIOUS`] = process.env[KEY]
  process.env[KEY] = 'b'.repeat(64)
  const counts = await rewrapByokSecrets({ dryRun: false })

  delete process.env[`${KEY}_PREVIOUS`]
  for (const name of ['mexerica_mail_drafts', 'mexerica_mail_draft_files'])
    expect(counts[name]).toMatchObject({ failed: 0, unmapped: 0 })
  const kept = (await only(one))!

  expect(await service.send(one, kept.id, yes(kept))).toMatchObject({ state: 'sent' })
  expect(servers.received[0]?.raw).toContain('plan.txt')
  await write({ accountId: kept.accountId }, one)
  for (const entry of MAIL_TEAM_DATA) await entry.eraseAccount?.(one.userId)
  expect([await left(one), await left(two), await left(three)]).toEqual([0, 2, 2])
  for (const entry of MAIL_TEAM_DATA) await entry.eraseTeam?.(two.teamId)
  await removeMailOnDeparture(three.teamId, three.userId)
  expect([await left(two), await left(three)]).toEqual([0, 0])
  process.env[KEY] = 'a'.repeat(64)
})

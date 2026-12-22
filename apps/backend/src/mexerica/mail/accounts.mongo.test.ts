// Mail accounts: whose they are, what is stored, which servers are reached and what a switch-off stops. Needs TEST_MONGODB_URI.
import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { rewrapByokSecrets } from '@/lib/byos/rewrap'
import { closeDb, connectDb, db } from '@/lib/db'

import { ACTIVITY_COLLECTION } from '../plugins/platform/activity'
import { COLLECTION } from '../plugins/platform/store'
import { MAIL_TEAM_DATA } from '../team-data/mail-data'

import { getAccount, listAccounts, mailAccounts, openFor, passwordOf } from './accounts'
import { connectBody } from './contract'
import { removeMailOnDeparture } from './departures'
import { dialPublic } from './network'
import { activateMail, deactivateMail, mailActive } from './plugin'
import { createMailService } from './service'
import { HOST, PASSWORD, USER, startMailServers, startPlain } from './test-servers'

import type { ImapRow } from './accounts'
import type { MailScope } from './plugin'

const KEY = 'LINEAR_TOKEN_ENCRYPTION_KEY'
const savedKeys = [KEY, `${KEY}_PREVIOUS`].map((name) => [name, process.env[name]] as const)
const [WRONG, NEXT] = ['wrong', 'another-fictional']
const teams: string[] = []
let servers: Awaited<ReturnType<typeof startMailServers>>
let service: ReturnType<typeof createMailService>

const body = (change: object = {}) =>
  connectBody.parse({
    address: USER,
    password: PASSWORD,
    imap: { host: HOST, port: 993, security: 'tls' },
    smtp: { host: HOST, port: 465, security: 'tls' },
    ...change,
  })
const imapAccount = async (scope: MailScope, id: string) => (await getAccount(scope, id)) as ImapRow
const codeOf = (work: Promise<unknown>) =>
  work.then(
    () => 'ok',
    (error: { code?: string }) => error.code,
  )
const until = async (ready: () => boolean) => {
  for (let i = 0; i < 200 && !ready(); i++) await Bun.sleep(10)
  expect(ready()).toBe(true)
}

async function person(teamId = new ObjectId().toHexString()): Promise<MailScope> {
  const scope = { teamId, userId: new ObjectId().toHexString() }

  teams.push(teamId)
  expect(await activateMail(scope)).toBe(true)

  return scope
}

beforeAll(async () => {
  if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
    throw new Error('Use an isolated test database')
  process.env[KEY] = 'a'.repeat(64)
  delete process.env[`${KEY}_PREVIOUS`]
  await connectDb()
  servers = await startMailServers()
  service = createMailService(servers.dial)
})
beforeEach(() => {
  servers.account.password = PASSWORD
  servers.imap.state.silent = false
  servers.dialed.length = 0
})
afterAll(async () => {
  servers.close()
  for (const name of [COLLECTION, ACTIVITY_COLLECTION, 'mexerica_mail_accounts'])
    await db()
      .collection(name)
      .deleteMany({ teamId: { $in: teams } })
  await closeDb()
  for (const [name, value] of savedKeys)
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
})

test('connecting signs in to both servers and stores the password sealed', async () => {
  const scope = await person()
  const account = await service.connect(scope, body({ displayName: 'Ana' }))

  expect(account).toMatchObject({ address: USER, displayName: 'Ana', status: 'connected' })
  expect(servers.dialed).toEqual([`${HOST}:993`, `${HOST}:465`])
  const stored = await mailAccounts().findOne({ _id: account.id })

  expect(JSON.stringify(stored)).not.toContain(PASSWORD)
  expect(JSON.stringify(await service.accounts(scope))).not.toMatch(/password|secret|username/iu)
  expect(passwordOf(stored as ImapRow)).toBe(PASSWORD)
})

test('a refused password stores nothing', async () => {
  const scope = await person()

  expect(await codeOf(service.connect(scope, body({ password: WRONG })))).toBe(
    'mail_sign_in_failed',
  )
  expect(await service.accounts(scope)).toEqual([])
})

test("nobody else lists, changes, removes or opens a person's account", async () => {
  const owner = await person()
  const teammate = await person(owner.teamId)
  const elsewhere = { ...owner, teamId: (await person()).teamId }
  const { id } = await service.connect(owner, body())

  await activateMail(elsewhere)
  for (const other of [teammate, elsewhere]) {
    expect(await service.accounts(other)).toEqual([])
    expect(await codeOf(service.update(other, id, { displayName: 'x' }))).toBe('mail_not_found')
    expect(await codeOf(service.update(other, id, { password: WRONG }))).toBe('mail_not_found')
    expect(await codeOf(service.remove(other, id))).toBe('mail_not_found')
    const { secret } = await imapAccount(owner, id)

    expect(() => openFor(other, id, secret)).toThrow()
    expect(() => openFor(owner, 'another-account', secret)).toThrow()
  }
  expect(await service.accounts(owner)).toHaveLength(1)
})

test('connecting an address again keeps one account, with its id and color', async () => {
  const scope = await person()
  const first = await service.connect(scope, body())
  const [again] = await Promise.all([
    service.connect(scope, body({ address: USER.toUpperCase(), username: USER })),
    service.connect(scope, body()),
  ])

  expect(again).toMatchObject({ id: first.id, color: first.color })
  expect(await listAccounts(scope)).toHaveLength(1)
})

test('a new password is tried before it replaces the old one', async () => {
  const scope = await person()
  const { id } = await service.connect(scope, body())

  expect(await codeOf(service.update(scope, id, { password: WRONG }))).toBe('mail_sign_in_failed')
  expect(passwordOf(await imapAccount(scope, id))).toBe(PASSWORD)
  servers.account.password = NEXT
  await service.update(scope, id, { password: NEXT })
  expect(passwordOf(await imapAccount(scope, id))).toBe(NEXT)
})

test('a private address is refused before any connection', async () => {
  for (const host of ['localhost.localdomain.localhost', 'mail.internal.local'])
    expect(await codeOf(dialPublic({ host, port: 993, security: 'tls' }))).toBe(
      'mail_host_not_allowed',
    )
  expect(connectBody.safeParse({ ...body(), imap: { host: '10.0.0.1', port: 993 } }).success).toBe(
    false,
  )
  expect(() => body({ imap: { host: HOST, port: 22, security: 'tls' } })).toThrow()
  expect(() => body({ smtp: { host: HOST, port: 25, security: 'none' } })).toThrow()
})

test('a certificate for another name is refused and the password is not sent', async () => {
  const scope = await person()
  const before = servers.imap.seen.filter((command) => command === 'LOGIN').length
  const other = { host: 'other.example.com', port: 993, security: 'tls' }

  expect(await codeOf(service.connect(scope, body({ imap: other })))).toBe('mail_unreachable')
  expect(servers.imap.seen.filter((command) => command === 'LOGIN')).toHaveLength(before)
})

test('a server without STARTTLS never receives the password', async () => {
  const scope = await person()
  const imap = await startPlain('* OK ready\r\n', (line) => {
    const tag = line.split(' ')[0]

    return line.includes('CAPABILITY')
      ? `* CAPABILITY IMAP4rev1\r\n${tag} OK done\r\n`
      : `${tag} BAD no\r\n`
  })
  const smtp = await startPlain('220 ready\r\n', (line) =>
    /^EHLO/iu.test(line) ? '250-mail\r\n250 AUTH PLAIN\r\n' : '502 no\r\n',
  )
  const plainImap = createMailService(async () => ({
    address: '127.0.0.1',
    port: imap.port,
    secure: false,
    tls: { servername: HOST },
  }))
  const plainSmtp = createMailService(async (endpoint) =>
    endpoint.port === 993
      ? servers.dial(endpoint)
      : { address: '127.0.0.1', port: smtp.port, secure: false, tls: { servername: HOST } },
  )

  try {
    expect(await codeOf(plainImap.connect(scope, body()))).toBe('mail_unreachable')
    expect(await codeOf(plainSmtp.connect(scope, body()))).toBe('mail_unreachable')
    expect(smtp.said.length).toBeGreaterThan(0)
    expect([...imap.said, ...smtp.said].join('')).not.toMatch(/LOGIN|AUTH|fictional/u)
  } finally {
    imap.close()
    smtp.close()
  }
})

test('switching off stops a sign-in in flight, closes its connection and stores nothing', async () => {
  const scope = await person()

  servers.imap.state.silent = true
  const open = servers.imap.open()
  const connecting = codeOf(service.connect(scope, body()))

  await until(() => servers.imap.open() > open)
  await deactivateMail(scope)
  expect(await connecting).toBe('mail_inactive')
  await until(() => servers.imap.open() <= open)
  expect(await listAccounts(scope)).toEqual([])
})

test('switched off, nothing answers and the accounts are kept for later', async () => {
  const scope = await person()

  await service.connect(scope, body())
  await deactivateMail(scope)
  expect(await mailActive(scope)).toBe(false)
  expect(await codeOf(service.accounts(scope))).toBe('mail_inactive')
  await activateMail(scope)
  expect(await service.accounts(scope)).toHaveLength(1)
})

test('leaving the team removes the accounts there and switches the plugin off', async () => {
  const scope = await person()
  const stays = await person(scope.teamId)

  await service.connect(scope, body())
  await service.connect(stays, body())
  await removeMailOnDeparture(scope.teamId, scope.userId)
  expect(await listAccounts(scope)).toEqual([])
  expect(await mailActive(scope)).toBe(false)
  expect(await listAccounts(stays)).toHaveLength(1)
})

test('deleting an account or a team erases its mail accounts', async () => {
  const entry = MAIL_TEAM_DATA[0]!
  const [one, two] = [await person(), await person()]

  await service.connect(one, body())
  await service.connect(two, body())
  await entry.eraseAccount?.(one.userId)
  expect(await listAccounts(one)).toEqual([])
  expect(await listAccounts(two)).toHaveLength(1)
  await entry.eraseTeam?.(two.teamId)
  expect(await listAccounts(two)).toEqual([])
})

test('a key rotation reseals the password', async () => {
  const scope = await person()
  const { id } = await service.connect(scope, body())

  process.env[`${KEY}_PREVIOUS`] = process.env[KEY]
  process.env[KEY] = 'b'.repeat(64)
  const counts = (await rewrapByokSecrets({ dryRun: false })).mexerica_mail_accounts!

  expect(counts.rewrapped).toBeGreaterThan(0)
  expect(counts).toMatchObject({ failed: 0, unmapped: 0 })
  delete process.env[`${KEY}_PREVIOUS`]
  expect(passwordOf(await imapAccount(scope, id))).toBe(PASSWORD)
})

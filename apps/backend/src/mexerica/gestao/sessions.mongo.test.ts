import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb, db } from '@/lib/db'
import { sha256Hex } from '@/mexerica/sha256-hex'

import { authorizeGestao } from './authorize'
import { runGestaoCommand } from './operator-command'
import { findActiveOperator, gestaoOperators, grantOperator } from './operators'
import {
  SESSION_IDLE_MS,
  SESSION_MAX_MS,
  endGestaoSession,
  findGestaoSession,
  gestaoSessions,
  startGestaoSession,
} from './sessions'

import type { GestaoAuditEntry } from './audit'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const tag = randomBytes(5).toString('hex')
const NOW = new Date()
const plus = (ms: number) => new Date(NOW.getTime() + ms)
const ana = new ObjectId()
const bruno = new ObjectId()
const users = () => db().collection<Record<string, unknown>>('users')
const deletions = () =>
  db().collection<{ _id: string } & Record<string, unknown>>('account_deletion_requests')
const base = { avatarURL: '', username: '', language: 'pt-BR', createdAt: NOW, updatedAt: NOW }

describe.skipIf(!mongoEnabled)('management area sessions', () => {
  beforeAll(async () => {
    await connectDb()
    await users().insertMany([
      { ...base, _id: ana, email: `ana.${tag}@example.com`, name: 'Ana' },
      { ...base, _id: bruno, email: `bruno.${tag}@example.com`, name: 'Bruno' },
    ])
  })

  afterAll(async () => {
    const ids = [ana, bruno].map((id) => id.toHexString())

    await users().deleteMany({ _id: { $in: [ana, bruno] } })
    await gestaoSessions().deleteMany({ userId: { $in: ids } })
    await gestaoOperators().deleteMany({ userId: { $in: ids } })
    await deletions().deleteMany({ _id: { $in: ids } })
    await closeDb()
  })

  test('a session is a fresh 32-byte token, stored only as a hash', async () => {
    const one = await startGestaoSession(ana.toHexString(), NOW, NOW)
    const two = await startGestaoSession(ana.toHexString(), NOW, NOW)

    expect(one.token).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(one.token).not.toBe(two.token)
    expect(one.expiresAt).toEqual(plus(SESSION_MAX_MS))
    expect(await gestaoSessions().countDocuments({ tokenHash: one.token })).toBe(0)
    expect(
      JSON.stringify(await gestaoSessions().find({ userId: ana.toHexString() }).toArray()),
    ).not.toContain(one.token)
    expect(await findGestaoSession(one.token, NOW)).toMatchObject({ userId: ana.toHexString() })
  })

  test('idle too long, past its end, ended or malformed: no session', async () => {
    const { token } = await startGestaoSession(ana.toHexString(), NOW, NOW)

    expect(await findGestaoSession(token, plus(SESSION_IDLE_MS - 1000))).not.toBeNull()
    expect(await findGestaoSession(token, plus(2 * SESSION_IDLE_MS))).toBeNull()
    const other = await startGestaoSession(ana.toHexString(), NOW, NOW)

    expect(await findGestaoSession(other.token, plus(SESSION_MAX_MS))).toBeNull()
    const third = await startGestaoSession(ana.toHexString(), NOW, NOW)

    expect(await endGestaoSession(third.token, NOW)).toBe(true)
    expect(await findGestaoSession(third.token, NOW)).toBeNull()
    for (const bad of [undefined, '', 'x', `${third.token}=`, 'a'.repeat(44)])
      expect(await findGestaoSession(bad, NOW)).toBeNull()
  })

  test('it is good only from the network it began at', async () => {
    const id = ana.toHexString()
    const find = (token: string, ip?: string) => findGestaoSession(token, NOW, ip)
    const v4 = await startGestaoSession(id, NOW, NOW, '192.0.2.10')
    const v6 = await startGestaoSession(id, NOW, NOW, '2001:db8:1:2:aaaa::1')

    expect(await find(v4.token, '192.0.2.10')).not.toBeNull()
    expect(await find(v4.token, '192.0.2.11')).toBeNull()
    expect(await find(v4.token)).toBeNull()
    // The same computer, with the half of its address that rotates.
    expect(await find(v6.token, '2001:0db8:1:2:bbbb:cccc:dddd:2')).not.toBeNull()
    expect(await find(v6.token, '2001:db8:1:3:aaaa::1')).toBeNull()
    await gestaoSessions().updateMany({ userId: id }, { $unset: { addressHash: '' } })
    expect(await find(v4.token, '192.0.2.10')).toBeNull()
  })

  test("the app's own cut ends it: sessions revoked by date, or a deletion asked for", async () => {
    const { token } = await startGestaoSession(bruno.toHexString(), NOW, NOW)

    expect(await findGestaoSession(token, NOW)).not.toBeNull()
    await users().updateOne(
      { _id: bruno },
      { $set: { sessionsInvalidBefore: Math.floor(NOW.getTime() / 1000) + 1 } },
    )
    expect(await findGestaoSession(token, NOW)).toBeNull()
    await users().updateOne({ _id: bruno }, { $unset: { sessionsInvalidBefore: '' } })
    expect(await findGestaoSession(token, NOW)).not.toBeNull()
    await deletions().insertOne({ _id: bruno.toHexString(), status: 'requested', dueAt: plus(1e9) })
    expect(await findGestaoSession(token, NOW)).toBeNull()
  })

  test('the server command records a grant before making it, and a revoke ends open sessions', async () => {
    const entries: GestaoAuditEntry[] = []
    const record = (entry: GestaoAuditEntry) => {
      entries.push(entry)

      return Promise.resolve()
    }
    const who = { email: `ANA.${tag}@example.com` }

    expect(
      await runGestaoCommand({ kind: 'grant', who, role: 'owner', days: 30 }, NOW, { record }),
    ).toContain('Granted owner')
    expect(entries).toEqual([
      expect.objectContaining({
        action: 'operators.grant.owner',
        outcome: 'allowed',
        target: { kind: 'operator', id: ana.toHexString() },
      }),
    ])
    expect(JSON.stringify(entries)).not.toContain('@')
    const { token } = await startGestaoSession(ana.toHexString(), NOW, NOW)

    expect(await runGestaoCommand({ kind: 'revoke', who }, NOW, { record })).toContain('Revoked')
    expect(entries.at(-1)).toMatchObject({ action: 'operators.revoke', outcome: 'allowed' })
    expect(await findActiveOperator(ana.toHexString(), NOW)).toBeNull()
    expect(await findGestaoSession(token, NOW)).toBeNull()
  })

  test('nothing is granted when the record cannot be written, nor to an unknown account', async () => {
    const failing = () => Promise.reject(new Error('write concern timeout'))
    const who = { user: bruno.toHexString() }

    await expect(
      runGestaoCommand({ kind: 'grant', who, role: 'owner', days: 30 }, NOW, { record: failing }),
    ).rejects.toThrow('write concern')
    expect(await gestaoOperators().findOne({ userId: bruno.toHexString() })).toBeNull()
    await expect(
      runGestaoCommand(
        { kind: 'grant', who: { email: 'nobody@example.com' }, role: 'owner', days: 1 },
        NOW,
      ),
    ).rejects.toThrow('No live account')
  })

  test('a request refused for want of a grant keeps no session alive; an allowed one does', async () => {
    const { token } = await startGestaoSession(bruno.toHexString(), NOW, NOW)
    const later = plus(10 * 60_000)
    const seen = async () =>
      (
        await gestaoSessions().findOne({
          tokenHash: sha256Hex(token),
        })
      )?.lastSeenAt

    await deletions().deleteMany({ _id: bruno.toHexString() })
    expect((await authorizeGestao(token, later)).ok).toBe(false)
    expect(await seen()).toEqual(NOW)
    await grantOperator({
      userId: bruno.toHexString(),
      role: 'viewer',
      grantedBy: 'server',
      expiresAt: plus(86_400_000),
      now: NOW,
    })
    expect((await authorizeGestao(token, later)).ok).toBe(true)
    expect(await seen()).toEqual(later)
  })
})

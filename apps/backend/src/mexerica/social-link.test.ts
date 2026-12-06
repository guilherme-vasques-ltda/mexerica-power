import { beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { signInSocial } from '@/lib/identity/social'
import { useDb } from '@/lib/test/doubles/db'
import { linksToExistingByEmail } from '@/mexerica/social-link'

type Doc = Record<string, unknown>
let docs: Doc[] = []
let updates: { filter: Doc; update: Doc }[] = []

const matches = (doc: Doc, filter: Doc) =>
  Object.entries(filter).every(([key, value]) => {
    if (value && typeof value === 'object' && '$exists' in value)
      return (doc[key] !== undefined) === value.$exists

    return String(doc[key]) === String(value)
  })

useDb({
  db: () => ({
    collection: () => ({
      findOne: async (filter: Doc) => docs.find((doc) => matches(doc, filter)) ?? null,
      updateOne: async (filter: Doc, update: { $set: Doc }) => {
        updates.push({ filter, update })
        const doc = docs.find((item) => matches(item, filter))

        if (doc) Object.assign(doc, update.$set)

        return { matchedCount: doc ? 1 : 0 }
      },
      insertOne: async (doc: Doc) => {
        docs.push(doc)
      },
    }),
  }),
})

const account = (extra: Doc = {}): Doc => ({
  _id: new ObjectId(),
  email: 'ana@example.com',
  name: 'Ana',
  username: 'ana',
  avatarURL: '',
  language: 'en-US',
  createdAt: new Date(),
  updatedAt: new Date(),
  ...extra,
})

beforeEach(() => {
  docs = []
  updates = []
})

describe('linksToExistingByEmail', () => {
  const verified = { sub: 'g', email: 'ana@example.com', email_verified: true }

  test('google with a verified email links, as boolean or string', () => {
    expect(linksToExistingByEmail('google', verified, {})).toBe(true)
    expect(linksToExistingByEmail('google', { ...verified, email_verified: 'true' }, {})).toBe(true)
  })

  test('an unverified email never links', () => {
    expect(linksToExistingByEmail('google', { ...verified, email_verified: false }, {})).toBe(false)
    expect(linksToExistingByEmail('google', { ...verified, email_verified: 'false' }, {})).toBe(
      false,
    )
    expect(linksToExistingByEmail('google', { sub: 'g', email: 'ana@example.com' }, {})).toBe(false)
  })

  test('only google links', () => {
    expect(linksToExistingByEmail('apple', verified, {})).toBe(false)
    expect(linksToExistingByEmail('oidc', verified, {})).toBe(false)
  })

  test('a deleted account or one with another google identity does not link', () => {
    expect(linksToExistingByEmail('google', verified, { deletedAt: new Date() })).toBe(false)
    expect(linksToExistingByEmail('google', verified, { googleID: 'other' })).toBe(false)
  })
})

describe('signInSocial with an existing email', () => {
  test('google with a verified email enters the existing account and keeps its login', async () => {
    const existing = account({ passwordHash: 'kept' })

    docs.push(existing)
    const { user } = await signInSocial('google', {
      sub: 'g1',
      email: 'ana@example.com',
      email_verified: true,
    })

    expect(user.id).toBe(String(existing._id))
    expect(existing.googleID).toBe('g1')
    expect(existing.passwordHash).toBe('kept')
    expect(docs).toHaveLength(1)
    const again = await signInSocial('google', { sub: 'g1' })

    expect(again.user.id).toBe(String(existing._id))
  })

  test('an email written with capitals or dots is compared as signup stores it', async () => {
    const existing = account()

    docs.push(existing)
    const { user } = await signInSocial('google', {
      sub: 'g2',
      email: 'Ana@Example.COM',
      email_verified: true,
    })

    expect(user.id).toBe(String(existing._id))
    await expect(
      signInSocial('google', { sub: 'g3', email: 'a.na@example.com', email_verified: true }),
    ).resolves.toBeDefined()
    expect(docs).toHaveLength(2)
  })

  test('an unverified email is refused', async () => {
    docs.push(account())
    await expect(
      signInSocial('google', { sub: 'g4', email: 'ana@example.com', email_verified: false }),
    ).rejects.toMatchObject({ status: 401, code: 'email_required' })
    expect(updates).toHaveLength(0)
  })

  test('apple does not link and the account stays untouched', async () => {
    const existing = account()

    docs.push(existing)
    await expect(
      signInSocial('apple', { sub: 'a1', email: 'ana@example.com', email_verified: true }),
    ).rejects.toMatchObject({ status: 409, code: 'account_exists' })
    expect(existing.appleID).toBeUndefined()
  })

  test('a deleted account is not brought back by the link', async () => {
    const existing = account({ deletedAt: new Date() })

    docs.push(existing)
    await expect(
      signInSocial('google', { sub: 'g5', email: 'ana@example.com', email_verified: true }),
    ).rejects.toMatchObject({ status: 409, code: 'account_exists' })
    expect(existing.googleID).toBeUndefined()
    expect(existing.deletedAt).toBeInstanceOf(Date)
  })

  test('an account deleted between the read and the write is not linked', async () => {
    const existing = account()

    docs.push(existing)
    const original = docs.find.bind(docs)

    docs.find = ((predicate: (doc: Doc) => boolean) => {
      const found = original(predicate)

      if (found && !found.deletedAt) found.deletedAt = new Date()

      return found && { ...found, deletedAt: undefined }
    }) as typeof docs.find
    await expect(
      signInSocial('google', { sub: 'g6', email: 'ana@example.com', email_verified: true }),
    ).rejects.toMatchObject({ status: 409, code: 'account_exists' })
    expect(existing.googleID).toBeUndefined()
  })
})

import { randomUUID } from 'node:crypto'

import { MongoServerError } from 'mongodb'
import { z } from 'zod'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { redactSecretsSync } from '@/lib/secrets/scan'

import { parsed } from '../bot-storage/http'

import { actorFor, denied, missing, permissions } from './access'
import { revision } from './retention'
import { ensureIndexes } from './document-indexes'
import { documents, saveObject } from './storage'

import type { Actor } from './access'
import type { DocumentRow } from './storage'
import type { BotStorageContext } from '../bot-storage/files'
import type { Filter } from 'mongodb'

const DAY = 86_400_000
const LIFETIME = 30 * DAY
const RECEIPT_LIFETIME = 7 * DAY
const LIMIT = 50
const fields = {
  title: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .regex(/^[^\r\n]+$/u),
  text: z.string().trim().min(1).max(1200),
}
const guid = z.guid()
const incoming = z.object({ id: guid, ...fields }).strict()
const decision = z.discriminatedUnion('action', [
  z.object({ action: z.literal('publish'), ...fields }).strict(),
  z.object({ action: z.enum(['decline', 'withdraw']) }).strict(),
])

type Suggestion = {
  _id: string
  teamId: string
  authorId: string
  createdAt: Date
  expiresAt: Date
  state: 'pending' | 'declined' | 'withdrawn' | 'published'
  /** The short note is gone as soon as a decision lands. */
  title?: string
  text?: string
  documentId?: string
}

export const wikiSuggestions = () => db().collection<Suggestion>('mexerica_drive_wiki_suggestions')
let indexing: Promise<unknown> | undefined

function indexes() {
  indexing ??= Promise.all([
    wikiSuggestions().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    wikiSuggestions().createIndex({ teamId: 1, state: 1, createdAt: 1 }),
    wikiSuggestions().createIndex({ teamId: 1, authorId: 1, state: 1, createdAt: 1 }),
  ]).catch((error: unknown) => {
    indexing = undefined
    throw error
  })

  return indexing
}

function changed(): never {
  throw new AppError(409, 'wiki_suggestion_changed', 'This suggestion already changed')
}

function pending(actor: Actor): Filter<Suggestion> {
  return { teamId: actor.teamId, state: 'pending', expiresAt: { $gt: new Date() } }
}

function publicationRights(actor: Actor) {
  return permissions(actor)({
    scope: 'team',
    ownerId: actor.userId,
    archived: false,
    grants: [],
  })
}

function readableText(title: string, text: string) {
  const combined = `${title}\n${text}`

  if (redactSecretsSync(combined) !== combined)
    throw new AppError(422, 'wiki_suggestion_secret', 'Remove any keys or passwords and try again')
}

export async function listSuggestions(actor: Actor) {
  if (actor.botId) return denied()
  const canReview = Boolean((await publicationRights(actor))?.canPublish)
  const filter = { ...pending(actor), ...(canReview ? {} : { authorId: actor.userId }) }
  const rows = await wikiSuggestions().find(filter).sort({ createdAt: 1 }).limit(LIMIT).toArray()
  const live = await actorFor(actor.teamId, actor.userId)
  const canStillReview = canReview && Boolean((await publicationRights(live))?.canPublish)

  return {
    items: rows.flatMap((row) => {
      const mine = row.authorId === actor.userId

      if ((!mine && !canStillReview) || !row.title || !row.text) return []

      return [
        {
          id: row._id,
          title: row.title,
          text: row.text,
          mine,
          canReview: canStillReview && !mine,
          expiresAt: row.expiresAt.toISOString(),
        },
      ]
    }),
  }
}

export async function submitSuggestion(actor: Actor, body: unknown) {
  if (actor.botId) return denied()
  const { id, title, text } = parsed(incoming, body)

  readableText(title, text)
  await indexes()
  await actorFor(actor.teamId, actor.userId)

  const collection = wikiSuggestions()
  const receipt = { ...pending(actor), _id: id, authorId: actor.userId, title, text }

  if (await collection.findOne(receipt)) return { ok: true }
  if (
    (await collection.countDocuments(
      { ...pending(actor), authorId: actor.userId },
      { limit: 10 },
    )) >= 10
  )
    throw new AppError(422, 'wiki_suggestion_limit', 'Withdraw a suggestion before sending another')
  const now = new Date()

  try {
    await collection.insertOne({
      _id: id,
      teamId: actor.teamId,
      authorId: actor.userId,
      state: 'pending',
      title,
      text,
      createdAt: now,
      expiresAt: new Date(now.getTime() + LIFETIME),
    })
  } catch (error) {
    if (!(error instanceof MongoServerError) || error.code !== 11000) throw error

    // An unanswered send can be retried with the same request. Never apply new text to it.
    if (!(await collection.findOne(receipt))) return changed()
  }

  return { ok: true }
}

export async function decideSuggestion(
  ctx: BotStorageContext,
  actor: Actor,
  id: string,
  body: unknown,
) {
  if (actor.botId) return denied()
  const filter = { teamId: actor.teamId, _id: parsed(guid, id), expiresAt: { $gt: new Date() } }
  const change = parsed(decision, body)
  const row = await wikiSuggestions().findOne(filter)
  const live = await actorFor(actor.teamId, actor.userId)

  if (!row) return missing()
  if (change.action === 'withdraw') {
    if (row.authorId !== actor.userId) return missing()
  } else {
    if (row.authorId === actor.userId || !(await publicationRights(live))?.canPublish)
      return missing()
  }

  if (row.state !== 'pending') return changed()
  if (change.action === 'publish') {
    readableText(change.title, change.text)

    return publish(ctx, live, row, change.title, change.text)
  }
  const state = change.action === 'withdraw' ? 'withdrawn' : 'declined'
  const result = await wikiSuggestions().updateOne(
    { ...pending(live), _id: row._id },
    {
      $set: { state, expiresAt: new Date(Date.now() + RECEIPT_LIFETIME) },
      $unset: { title: '', text: '' },
    },
  )

  if (!result.matchedCount) return changed()

  return { ok: true }
}

async function publish(
  ctx: BotStorageContext,
  actor: Actor,
  suggestion: Suggestion,
  title: string,
  text: string,
) {
  const rights = await publicationRights(actor)

  if (!rights?.canPublish) return denied()
  const head = revision(actor, { title, folder: '', template: false }, 1)
  const row: DocumentRow = {
    _id: randomUUID(),
    teamId: actor.teamId,
    scope: 'team',
    // The reviewer publishes a separate piece of text. No pointer to its draft or author goes out.
    ownerId: actor.userId,
    archived: false,
    sequence: 1,
    head,
    published: head,
    publicationId: randomUUID(),
    history: [],
    comments: [],
    grants: [],
  }

  await ensureIndexes()
  await saveObject(
    ctx,
    actor,
    rights.payer,
    row,
    { bytes: new TextEncoder().encode(asPlainMarkdown(text)), contentType: 'text/markdown' },
    async (file, session) => {
      const live = await actorFor(actor.teamId, actor.userId)
      const latest = await permissions(live)(row)

      await actorFor(actor.teamId, suggestion.authorId)

      if (!latest?.canPublish || latest.payer !== rights.payer) return denied()
      const result = await wikiSuggestions().updateOne(
        { ...pending(live), _id: suggestion._id },
        {
          $set: {
            state: 'published',
            documentId: row._id,
            expiresAt: new Date(Date.now() + RECEIPT_LIFETIME),
          },
          $unset: { title: '', text: '' },
        },
        { session },
      )

      if (!result.matchedCount) return changed()
      row.head.fileId = file._id
      await documents().insertOne(row, { session })
    },
  )

  return { documentId: row._id }
}

// This form takes plain text. Keep Markdown punctuation literal, including image and link syntax.
function asPlainMarkdown(text: string) {
  return text.replace(/[\\`*_{}[\]()#+\-.!<>|~]/gu, '\\$&')
}

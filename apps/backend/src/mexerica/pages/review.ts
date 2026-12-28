import { createHash } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { reviewed, UNSAFE_PREVIEW } from '@/mexerica/publication-review/state'

import { prototypes } from '../prototypes/store'
import { writePrototype } from '../prototypes/write'

import { callPages } from './gateway'
import { withoutDecidedShare } from './review-status'

import type { Prototype } from '../prototypes/store'
import type { PageReviewBase, PageState, PublishedPage } from './gateway'
import type { MexericaPagesSettings } from '@/config/mexerica-pages'
import type { RejectionReason, ReviewState } from '@/mexerica/publication-review/state'

type Settings = NonNullable<MexericaPagesSettings>

export type Publication = {
  version: number
  html: string
  requestId: string
  replaces?: { id: string; version: number }
}

type Candidate = {
  before: PageState
  version: number
  title: string
} & ({ action: 'share'; fingerprint: string } | { action: 'update'; input: Publication })

export type PageReview = {
  pageId: string
  request?: { id: string; fingerprint: string }
} & ReviewState<Candidate>

const digest = (value: string) => createHash('sha256').update(value).digest('hex')
const active = { deletingPage: { $exists: false }, erasingAccountSpaces: { $exists: false } }
const reference = (line: Prototype) => ({ _id: line._id, userId: line.userId, ...active })
const conflict = () =>
  new AppError(409, 'pages_conflict', 'The page changed. Reload and try again.')

export async function clearPageReview(line: Prototype) {
  if (line.publicationReview)
    await prototypes().updateOne(reference(line), { $unset: { publicationReview: '' } })
}

const previewable = (html: string) => Boolean(html.trim()) && Buffer.byteLength(html) <= 2_000_000

export function replayUpdate(line: Prototype, input: Publication) {
  const state = line.publicationReview

  if (!state?.request || state.request.id !== input.requestId) return null
  if (state.request.fingerprint !== updateFingerprint(input))
    throw new AppError(
      409,
      'pages_idempotency_conflict',
      'This request was already used for another change',
    )

  return state
}

function updateFingerprint(input: Publication) {
  return digest(JSON.stringify([input.version, input.html, input.replaces]))
}

async function submit(
  line: Prototype,
  pageId: string,
  candidate: Candidate,
  html: string,
  request?: PageReview['request'],
) {
  const previous = line.publicationReview

  if (
    previous?.pageId === pageId &&
    previous.status === 'pending' &&
    candidate.action === 'share' &&
    previous.candidate.action === 'share' &&
    candidate.title === previous.candidate.title &&
    candidate.version === previous.candidate.version &&
    candidate.before.title === previous.candidate.before.title &&
    candidate.before.visibility === previous.candidate.before.visibility &&
    candidate.fingerprint === previous.candidate.fingerprint
  )
    return previous
  const submittedAt = new Date()
  const id = new ObjectId()
  const base = { pageId, id, submittedAt, ...(request ? { request } : {}) }
  const state: PageReview = previewable(html)
    ? { ...base, status: 'pending', candidate }
    : { ...base, status: 'rejected', reason: UNSAFE_PREVIEW, decidedAt: submittedAt }
  const result = await prototypes().updateOne(reference(line), {
    $set: { publicationReview: state },
  })

  if (!result.matchedCount) throw conflict()

  return state
}

export async function requestShare(
  settings: Settings,
  line: Prototype,
  page: PublishedPage,
  title = page.title,
) {
  const { id, version } = page
  const inspected = await callPages(settings, 'inspect', line.userId, { id, version })

  if (inspected.title !== page.title || inspected.visibility !== page.visibility) throw conflict()

  return submit(
    await withoutDecidedShare(settings, line),
    id,
    {
      before: { title: inspected.title, visibility: inspected.visibility },
      version,
      title,
      action: 'share',
      fingerprint: digest(inspected.html),
    },
    inspected.html,
  )
}

export async function requestUpdate(line: Prototype, page: PublishedPage, input: Publication) {
  const kept = line.versions.find(({ version }) => version === input.version)

  if (!kept) throw new AppError(404, 'not_found', 'Page not found')

  return submit(
    line,
    page.id,
    {
      before: { title: page.title, visibility: page.visibility },
      version: page.version,
      title: kept.title,
      action: 'update',
      input,
    },
    input.html,
    { id: input.requestId, fingerprint: updateFingerprint(input) },
  )
}

export async function pendingPages(before: ObjectId | undefined, limit: number) {
  const found = await prototypes()
    .find(
      {
        ...active,
        'publicationReview.status': 'pending',
        ...(before ? { 'publicationReview.id': { $lt: before } } : {}),
      },
      { projection: { 'publicationReview.id': 1, 'publicationReview.submittedAt': 1 } },
    )
    .sort({ 'publicationReview.id': -1 })
    .limit(limit)
    .toArray()

  return found.flatMap(({ publicationReview: entry }) =>
    entry
      ? [{ kind: 'page' as const, id: entry.id.toHexString(), submittedAt: entry.submittedAt }]
      : [],
  )
}

const pending = (id: ObjectId) => ({
  ...active,
  'publicationReview.id': id,
  'publicationReview.status': 'pending',
})

async function fetchCandidate(
  settings: Settings,
  line: Prototype,
  review: PageReview & { status: 'pending' },
) {
  const { candidate, pageId } = review

  if (candidate.action === 'update') return candidate.input.html
  try {
    const actual = await callPages(settings, 'inspect', line.userId, {
      id: pageId,
      version: candidate.version,
    })
    const sameHTML = digest(actual.html) === candidate.fingerprint
    const unchanged =
      actual.title === candidate.before.title && actual.visibility === candidate.before.visibility
    const alreadyApplied = actual.title === candidate.title && actual.visibility === 'link'

    return sameHTML && (unchanged || alreadyApplied) ? actual.html : null
  } catch (error) {
    if (error instanceof AppError && (error.status === 404 || error.status === 409)) return null
    throw error
  }
}

export async function previewPage(settings: Settings, id: ObjectId) {
  const line = await prototypes().findOne(pending(id))
  const review = line?.publicationReview

  if (!line || review?.status !== 'pending') return null
  const results = await callPages(settings, 'reviewStatus', '', { refs: [id.toHexString()] })
  const html = await fetchCandidate(settings, line, review)
  const panelOrigin = config.mexericaGestao.entry?.origin
  const preview =
    html && previewable(html) && panelOrigin
      ? await callPages(settings, 'preview', line.userId, { html, panelOrigin })
      : null

  return { title: review.candidate.title, previewUrl: preview?.url ?? null, decision: results[0] }
}

type PublishVersion = (
  settings: Settings,
  owner: string,
  line: Prototype,
  input: Publication,
  reviewBase: PageReviewBase,
) => Promise<{ id: string; version: number }>

export async function decidePage(
  settings: Settings,
  id: ObjectId,
  reason: RejectionReason | undefined,
  now: Date,
  publishVersion: PublishVersion,
) {
  const found = await prototypes().findOne(pending(id), { projection: { _id: 1 } })

  if (!found) return false

  return writePrototype(found._id, async (verify) => {
    const line = await prototypes().findOne({ _id: found._id, ...pending(id) })
    const review = line?.publicationReview

    if (!line || review?.status !== 'pending') return false
    const { candidate, pageId, request } = review
    const reference = id.toHexString()

    await verify()
    let refusal = reason

    if (reason === undefined) {
      const status = await callPages(settings, 'reviewStatus', '', { refs: [reference] })

      if (status[0]?.state === 'rejected') return false
      if (candidate.action === 'update') {
        const kept = line.versions.find(({ version }) => version === candidate.input.version)

        if (kept?.title !== candidate.title || !previewable(candidate.input.html)) return false
        await verify()
        await publishVersion(settings, line.userId, line, candidate.input, {
          ...candidate.before,
          reference,
        })
      } else {
        const { version, before, title } = candidate

        await verify()
        await callPages(settings, 'review', line.userId, {
          id: pageId,
          version,
          before,
          title,
          requestId: reference,
        })
      }
    } else {
      const result = await callPages(settings, 'rejectReview', line.userId, {
        id: pageId,
        reference,
        reason,
      })

      if (result.reason === 'withdrawn') return false
      refusal = result.reason
    }
    await verify()
    const state: PageReview = {
      ...reviewed(review, refusal, now),
      pageId,
      ...(request ? { request } : {}),
    }
    const result = await prototypes().updateOne(
      { _id: found._id, ...pending(id) },
      { $set: { publicationReview: state } },
    )

    return Boolean(result.modifiedCount)
  })
}

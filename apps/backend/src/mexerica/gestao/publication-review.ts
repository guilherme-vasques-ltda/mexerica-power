import { ObjectId } from 'mongodb'
import { z } from 'zod'

import { config } from '@/config'
import { AppError } from '@/lib/errors'

import { publishVersion } from '../pages/publish'
import { decidePage, pendingPages, previewPage } from '../pages/review'
import { decideAvatar, pendingAvatars, previewAvatar } from '../publication-review/avatars'
import { REJECTION_REASONS } from '../publication-review/state'

import type { Operation } from './operations'

export const PUBLICATION_REVIEW_READ = 'publication_review.read'
export const PUBLICATION_REVIEW_DECIDE = 'publication_review.decide'
export const publicationReviewOperation = (key: string) => key.includes(' /v1/publication-review/')

const id = z
  .string()
  .regex(/^[a-f0-9]{24}$/u)
  .transform((value) => new ObjectId(value))
const subject = z.strictObject({ id, kind: z.enum(['page', 'avatar']) })
const list = z.strictObject({ before: id.optional() })
const approve = subject.extend({ confirmed: z.literal(true) })
const reasonSchema = z.enum(REJECTION_REASONS)
const reject = approve.extend({ reason: reasonSchema })
const PAGE_SIZE = 30

const invalid = { status: 400 as const, body: { error: { code: 'bad_request' } } }
const missing = { status: 404 as const, body: { error: { code: 'not_found' } } }
const stale = { status: 400 as const, body: { error: { code: 'review_target_changed' } } }
const target: Operation['target'] = (body) => {
  const ref = subject.safeParse({ id: body.id, kind: body.kind })

  return ref.success ? { kind: 'publication_review', id: ref.data.id.toHexString() } : undefined
}

function decision(action: 'approve' | 'reject'): Operation {
  return {
    action: `publication_review.${action}`,
    capability: PUBLICATION_REVIEW_DECIDE,
    recordFirst: true,
    target,
    async run({ body, now }) {
      const input = (action === 'approve' ? approve : reject).safeParse(body)

      if (!input.success) return invalid
      const { id: reference, kind } = input.data
      const reason = action === 'reject' ? reasonSchema.parse(body.reason) : undefined
      const pages = config.mexericaPages

      try {
        const done =
          kind === 'page'
            ? pages && (await decidePage(pages, reference, reason, now, publishVersion))
            : await decideAvatar(reference, reason, now)

        return done === null ? missing : done ? { body: { done: true } } : stale
      } catch (error) {
        if (error instanceof AppError && (error.status === 404 || error.status === 409))
          return stale
        throw error
      }
    },
  }
}

export function publicationReviewOperations(): Record<string, Operation> {
  return {
    'POST /v1/publication-review/list': {
      action: 'publication_review.list',
      capability: PUBLICATION_REVIEW_READ,
      limit: 'read',
      async run({ body }) {
        const input = list.safeParse(body)

        if (!input.success) return invalid
        const { before } = input.data
        const [pages, avatars] = await Promise.all([
          config.mexericaPages ? pendingPages(before, PAGE_SIZE + 1) : [],
          pendingAvatars(before, PAGE_SIZE + 1),
        ])
        const rows = [...pages, ...avatars].sort((a, b) => b.id.localeCompare(a.id))
        const items = rows.slice(0, PAGE_SIZE)

        return { body: { items, next: rows.length > PAGE_SIZE ? items.at(-1)?.id : undefined } }
      },
    },
    'POST /v1/publication-review/read': {
      action: 'publication_review.read',
      capability: PUBLICATION_REVIEW_READ,
      recordFirst: true,
      target,
      limit: 'read',
      async run({ body }) {
        const input = subject.safeParse(body)

        if (!input.success) return invalid
        const { id: reference, kind } = input.data
        const preview =
          kind === 'page'
            ? config.mexericaPages && (await previewPage(config.mexericaPages, reference))
            : await previewAvatar(reference)

        return preview ? { body: { id: reference.toHexString(), kind, ...preview } } : missing
      },
    },
    'POST /v1/publication-review/approve': decision('approve'),
    'POST /v1/publication-review/reject': decision('reject'),
  }
}

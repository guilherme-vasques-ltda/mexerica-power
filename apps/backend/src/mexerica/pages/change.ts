import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'
import { publicationReviewEnabled } from '@/mexerica/publication-review/names'
import { reviewSummary } from '@/mexerica/publication-review/state'

import { prototypes } from '../prototypes/store'
import { writePrototype } from '../prototypes/write'
import { requirePublicationReviewReady } from '../moderation/readiness'

import { pageCloudUntil } from './cloud-expiry'
import { allPages, callPages, findPage } from './gateway'
import { clearPageReview, requestShare } from './review'

import type { MexericaPagesSettings } from '@/config/mexerica-pages'

type Settings = NonNullable<MexericaPagesSettings>
type Change = {
  id: string
  version: number
  action: 'title' | 'visibility' | 'renew'
  value?: string
}

const conflict = () =>
  new AppError(409, 'pages_conflict', 'The page changed. Reload and try again.')

export async function changePage(settings: Settings, owner: string, change: Change) {
  if (!publicationReviewEnabled() || change.action === 'renew')
    return applyChange(settings, owner, change)
  const { pages } = await allPages(settings, owner)
  const base = pages.find(({ id }) => id === change.id)

  if (!base) throw conflict()

  return writePrototype(base.source, async (verify) => {
    const { page } = await findPage(settings, owner, base.source)

    if (page?.id !== base.id || page.version !== change.version) throw conflict()
    const line = await prototypes().findOne({
      _id: base.source,
      userId: owner,
      deletingPage: { $exists: false },
      erasingAccountSpaces: { $exists: false },
    })
    const wantsLink = change.action === 'visibility' && change.value === 'link'
    const publicRename = change.action === 'title' && page.visibility === 'link'

    await verify()
    if (wantsLink && page.visibility === 'link')
      return { id: page.id, ...reviewSummary(line?.publicationReview) }
    if (wantsLink || publicRename) {
      if (!line) throw conflict()
      await requirePublicationReviewReady()
      const review = await requestShare(settings, line, page, wantsLink ? undefined : change.value)

      return { id: page.id, ...reviewSummary(review) }
    }
    const ongoing = line?.publicationReview

    if (
      change.action === 'visibility' &&
      change.value === 'private' &&
      ongoing?.status === 'pending'
    ) {
      await callPages(settings, 'rejectReview', owner, {
        id: page.id,
        reference: ongoing.id.toHexString(),
        reason: 'withdrawn',
      })
    }

    if (
      line &&
      change.action === 'title' &&
      change.value &&
      line.publicationReview?.status === 'pending'
    ) {
      await requirePublicationReviewReady()
      const result = await applyChange(settings, owner, change)
      const review = await requestShare(settings, line, { ...page, title: change.value })

      return { ...result, ...reviewSummary(review) }
    }
    const result = await applyChange(settings, owner, change)

    if (line) await clearPageReview(line)

    return result
  })
}

async function applyChange(settings: Settings, owner: string, change: Change) {
  const { action, value } = change
  const origin =
    action === 'renew'
      ? await prototypes().findOne(
          { userId: owner, 'online.pageId': change.id, deletingPage: { $exists: false } },
          { projection: { teamId: 1 } },
        )
      : null
  const cloudUntil = origin ? await pageCloudUntil(owner, origin.teamId) : undefined
  const result = await callPages(settings, 'change', owner, { ...change, cloudUntil })

  logEvent('info', 'pages.changed', {
    action,
    ...(action === 'visibility' ? { visibility: value } : {}),
  })

  return result
}

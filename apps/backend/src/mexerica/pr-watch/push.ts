// The phone notice for a linked PR's review watch, like the skill pack notice:
// an Android app from before review watch reads the unknown `kind` as no chat.
import { logError } from '@/lib/observability'
import { createNoticePush } from '@/mexerica/notice-push'
import { fillTemplate, pushTemplate } from '@/mexerica/push-copy'

import { MAX_AUTO_FIXES } from './policy'

import type { NoticePushDeps } from '@/mexerica/notice-push'

export type PrWatchNotice = {
  teamId: string
  sessionId: string
  resourceKey: string
  title: string
  status: 'green' | 'paused'
  count?: number
}

export type PrWatchPushDeps = NoticePushDeps

export const PR_WATCH_PUSH_KIND = 'mexerica-pr-watch'

export function prWatchAlert(notice: PrWatchNotice, language: string | null = null) {
  if (notice.status === 'green')
    return {
      title: pushTemplate(language, 'prWatchGreenTitle'),
      body: fillTemplate(pushTemplate(language, 'prWatchGreenBody'), { title: notice.title }),
    }

  return {
    title: pushTemplate(language, 'prWatchPausedTitle'),
    body: fillTemplate(pushTemplate(language, 'prWatchPausedBody'), {
      title: notice.title,
      count: notice.count ?? MAX_AUTO_FIXES,
    }),
  }
}

export function createPrWatchPush(deps?: PrWatchPushDeps) {
  const push = createNoticePush(deps)

  return (userId: string, notice: PrWatchNotice): Promise<void> =>
    push(userId, {
      kind: PR_WATCH_PUSH_KIND,
      about: 'review',
      teamId: notice.teamId,
      key: `pr-watch:${notice.resourceKey}`,
      alert: (language) => prWatchAlert(notice, language),
      data: { sessionId: notice.sessionId, status: notice.status },
    })
}

let sender: ReturnType<typeof createPrWatchPush> | null = null

export async function pushPrWatchNotice(userId: string, notice: PrWatchNotice): Promise<void> {
  sender ??= createPrWatchPush()
  try {
    await sender(userId, notice)
  } catch (error) {
    logError('mexerica.pr_watch.push_failed', error)
  }
}

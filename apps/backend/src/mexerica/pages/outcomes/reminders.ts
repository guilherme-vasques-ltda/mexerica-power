import { config } from '@/config'

import { mayInterrupt } from '../../berga/brief-policy'
import { readPreferences } from '../../berga/brief-store'
import { silencedUntilOf } from '../../silence/store'
import { allPages } from '../gateway'

import { DAYS, unchanged, windows } from './policy'
import { outcomes } from './store'

import type { MexericaPagesSettings } from '@/config/mexerica-pages'
import type { BergaAttentionItem } from '../../berga/attention'
import type { BriefScope } from '../../berga/brief-store'

/** The private Inbox shows one persistent item per due check until the person handles it. */
export async function pageOutcomeReminders(
  scope: BriefScope,
  now = new Date(),
  settings: MexericaPagesSettings = config.mexericaPages,
): Promise<BergaAttentionItem[]> {
  if (!settings || !config.mexericaPageOutcomes) return []
  const seconds = now.getTime() / 1000
  const waiting = await outcomes()
    .find(
      {
        ...scope,
        $or: DAYS.map((day) => ({
          'target.updated': { $lte: windows(seconds, day).start },
          [`reviews.${day}`]: { $exists: false },
        })),
      },
      { projection: { target: 1, 'reviews.14.result.state': 1, 'reviews.28.result.state': 1 } },
    )
    .sort({ 'target.updated': -1 })
    .limit(50)
    .toArray()

  if (!waiting.length) return []
  const [{ preferences }, silence] = await Promise.all([
    readPreferences(scope),
    silencedUntilOf(scope.userId, now),
  ])

  if (!mayInterrupt(preferences, now, silence)) return []
  const { pages } = await allPages(settings, scope.userId)
  const live = new Map(pages.map((page) => [page.id, page]))

  return waiting.flatMap((row) =>
    DAYS.flatMap((day): BergaAttentionItem[] => {
      const { end } = windows(row.target.updated, day)

      if (
        row.reviews?.[day] ||
        end > seconds ||
        !unchanged(live.get(row.target.id), row.target, end, seconds)
      )
        return []

      return [
        {
          kind: 'page_check',
          key: `page-check:${row._id}:${day}`,
          checkDay: day,
          title: 'Page checks',
          at: new Date(end * 1000).toISOString(),
        },
      ]
    }),
  )
}

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect } from 'react'

import { api } from '../../api'

import { useInboxBadge } from '../../components/sidebar/use-inbox-badge'

import type { Section } from '../../components/sidebar/types'

/** Unread Bots, Tasks waiting on the viewer, and the Inbox, in page order. */
export type SidebarCounts = readonly [number, number, number]

/** The counts the tabs show, from the team's Bots and Tasks sections. */
export function sidebarCounts(sections: Section[], inboxCount: number): SidebarCounts {
  // An open question counts on the Inbox alone, not again on the Bot or Task that asked.
  const taskCount = sections
    .flatMap((section) => (section.title === 'Tasks' ? section.items : []))
    .filter(
      (item) => item.task && !item.bot && item.taskState === 'attention' && item.dot !== 'waiting',
    ).length
  const botCount = new Set(
    sections
      .flatMap((section) => (section.title === 'Channels' ? section.items : []))
      .filter((item) => item.channel && !item.botNested && item.unread && item.dot !== 'waiting')
      .map((item) => item.key),
  ).size

  return [botCount, taskCount, inboxCount]
}

/**
 * The tabs' counts, and the Dock badge that adds them up. Call it once per
 * sidebar: whoever draws the tabs and the pages shares the result.
 */
export function useSidebarCounts(sections: Section[], teamId: string): SidebarCounts {
  const counts = sidebarCounts(sections, useInboxBadge(teamId))
  const total = counts[0] + counts[1] + counts[2]

  useEffect(() => {
    api.appSetDockBadge(total).catch(() => {})
  }, [total])
  // Signing out or leaving the team must not leave the last count on the Dock.
  useEffect(() => () => void api.appSetDockBadge(0).catch(() => {}), [])

  return counts
}

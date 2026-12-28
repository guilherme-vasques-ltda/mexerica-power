// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect } from 'react'

import { api } from '../../api'

import { useInboxBadge } from '../../components/sidebar/use-inbox-badge'
import { countUnreadTasks, unreadSidebarItems } from '../../components/sidebar/unread-task-count'

import type { Section } from '../../components/sidebar/types'

/** Unread Bots, unread Tasks, and the Inbox, in page order. */
export type SidebarCounts = readonly [number, number, number]

/** The counts the tabs show, from the team's Bots and Tasks sections. */
export function sidebarCounts(sections: Section[], inboxCount: number): SidebarCounts {
  return [unreadSidebarItems(sections, 0).length, countUnreadTasks(sections), inboxCount]
}

function attentionTaskCount(sections: Section[]): number {
  return sections
    .flatMap((section) => (section.title === 'Tasks' ? section.items : []))
    .filter(
      (item) => item.task && !item.bot && item.taskState === 'attention' && item.dot !== 'waiting',
    ).length
}

/**
 * The tabs' counts, and the Dock badge that adds them up. Call it once per
 * sidebar: whoever draws the tabs and the pages shares the result.
 */
export function useSidebarCounts(sections: Section[], teamId: string): SidebarCounts {
  const inbox = useInboxBadge(teamId)
  const bots = unreadSidebarItems(sections, 0)
  const counts: SidebarCounts = [bots.length, countUnreadTasks(sections), inbox]
  const total = bots.filter((item) => item.channel).length + attentionTaskCount(sections) + inbox

  useEffect(() => {
    api.appSetDockBadge(total).catch(() => {})
  }, [total])
  // Signing out or leaving the team must not leave the last count on the Dock.
  useEffect(() => () => void api.appSetDockBadge(0).catch(() => {}), [])

  return counts
}

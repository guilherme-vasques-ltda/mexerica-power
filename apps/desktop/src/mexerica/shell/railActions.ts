import {
  modeItems,
  readModeSelection,
  restoreModeItem,
} from '../../components/sidebar/sidebarSelection'

import type { SidebarPage } from '../../components/sidebar/swipe-gesture'
import type { Section } from '../../components/sidebar/types'

/**
 * What a rail tab selects first when pressed from an open scope (a cloud
 * account, a cluster under one, a Cloudflare zone, Grafana, a repository), so
 * the press lands on the team's list at any depth, not one level up.
 *
 * A `team.*` key leaves any scope for the team (`sidebarKeyTabUpdate`). The
 * page change selects one itself when it falls back to `team.inbox` or
 * `team.agent`; when it would reopen a remembered chat instead, that page's
 * `team.*` key goes first. Null when the page change needs no help.
 */
export function scopeExitKey(
  next: SidebarPage,
  sections: Section[],
  teamId: string,
): 'team.agent' | null {
  if (next === 2) return null
  const mode = next === 0 ? 1 : 2
  const target = restoreModeItem(modeItems(sections, mode), readModeSelection(teamId, mode))

  return target && !target.key.startsWith('team.') ? 'team.agent' : null
}

/**
 * A rail tab press: from an open scope, at any depth, it first leaves the scope
 * when the page change alone would not (`scopeExitKey`), then changes the page.
 */
export function railTabPicker({
  teamView,
  sections,
  teamId,
  onSelect,
  changePage,
}: {
  teamView: boolean
  sections: Section[]
  teamId: string
  onSelect: (key: string) => void
  changePage: (page: SidebarPage) => void
}): (next: SidebarPage) => void {
  return (next) => {
    const exit = teamView ? null : scopeExitKey(next, sections, teamId)

    if (exit) onSelect(exit)
    changePage(next)
  }
}

/**
 * How the Settings menu's Archive item opens the archived chats: the list's
 * own popover while the team's pages are on screen, else the Archive page.
 * The popover hangs off the list, so with the list collapsed (and not peeking)
 * or a scope shown in its place there is nothing on screen to hang it from.
 */
export function archiveOpener({
  teamView,
  listHidden,
  show,
  onSelect,
}: {
  teamView: boolean
  listHidden: boolean
  show: () => void
  onSelect: (key: string) => void
}): () => void {
  return teamView && !listHidden ? show : () => onSelect('team.archived-chats')
}

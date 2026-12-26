// Original code for Mexerica (MEP-1759).
import { useSyncExternalStore } from 'react'

import { pageLocationForTab } from '../../app/workspaceTabFactory'
import {
  ARTIFACT_PAGE,
  readArtifactLine,
  subscribeSessionArtifacts,
} from '../../lib/sessionArtifacts'

import { panelFavoriteHref, readPanelFavorite } from './link'

import type { WorkspaceTabState } from '../../app/workspaceTabState'

/**
 * The address a dock tab is starred under, or null when it cannot be. An
 * artifact goes with the conversation on screen, once that chat shows it.
 */
export function useTabFavoriteHref(
  tabs: readonly WorkspaceTabState[],
  sessionId: string | null,
  isFavorited: (teamId: string, appHref: string) => boolean,
) {
  // Renders again once the chat publishes an artifact one of these tabs shows.
  useSyncExternalStore(subscribeSessionArtifacts, () =>
    tabs
      .map((tab) =>
        tab.active === ARTIFACT_PAGE && readArtifactLine(sessionId, tab.filter) ? '1' : '0',
      )
      .join(''),
  )

  return (tab: WorkspaceTabState): string | null => {
    const pageHref = pageLocationForTab(tab).href

    if (tab.active !== ARTIFACT_PAGE) return pageHref
    if (!readPanelFavorite(pageHref)) return null
    const href = panelFavoriteHref(tab.scope.teamId, tab.filter, sessionId)

    if (href && readArtifactLine(sessionId, tab.filter)) return href
    // Not shown by this chat: only a favorite already saved can be removed.
    const saved = href ?? pageHref

    return isFavorited(tab.scope.teamId, saved) ? saved : null
  }
}

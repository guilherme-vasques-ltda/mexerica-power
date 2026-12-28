// Original code for Mexerica (MEP-1759).
import { useCallback } from 'react'

import { useWorkspaceLinkOpeners } from '../../app/workspace/useWorkspaceLinkOpeners'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { readArtifactLine } from '../../lib/sessionArtifacts'
import {
  addSidebarFavorite,
  favoriteIdentity,
  moveSidebarFavorite,
  readSidebarFavorites,
  removeSidebarFavorite,
} from '../../lib/sidebarFavorites'
import { toAbsoluteAtlasUrl } from '../../lib/webBaseUrl'

import { panelConversationPath, panelFavoriteHref, readPanelFavorite } from './link'

import type { PanelFavorite } from './link'

/** The link openers, with a starred artifact's favorite sent to its conversation. */
export function useStarredPanelLinkOpeners(a: Parameters<typeof useWorkspaceLinkOpeners>[0]) {
  const openers = useWorkspaceLinkOpeners(a)
  const { openAppOpenDeepLink, onSidebarOpenPath: openPage } = openers
  const { user, workspaceStore } = a
  const onSidebarOpenPath = useCallback(
    (href: string, favoriteLabel: string, newTab: boolean) => {
      const panel = readPanelFavorite(href)

      if (!panel) {
        openPage(href, favoriteLabel, newTab)

        return
      }
      openPanelFavorite({
        panel,
        href,
        userId: user.id,
        openSessionId: workspaceStore.getState().sessionId,
        open: (path) => openAppOpenDeepLink({ path, url: toAbsoluteAtlasUrl(path) }),
      })
    },
    [openAppOpenDeepLink, openPage, user.id, workspaceStore],
  )

  return { ...openers, onSidebarOpenPath }
}

/**
 * Opens a starred artifact in its conversation. A favorite saved without one
 * takes the open chat's when that chat shows the artifact.
 */
function openPanelFavorite({
  panel,
  href,
  userId,
  openSessionId,
  open,
}: {
  panel: PanelFavorite
  href: string
  userId: string
  openSessionId: string | null
  open: (path: string) => void
}): void {
  const { teamId, artifactId } = panel

  if (panel.sessionId) {
    open(panelConversationPath(teamId, panel.sessionId, artifactId))

    return
  }
  const identity = favoriteIdentity({ href })
  const durable = panelFavoriteHref(teamId, artifactId, openSessionId)

  if (openSessionId && durable && readArtifactLine(openSessionId, artifactId)) {
    const saved = readSidebarFavorites(userId, teamId).find(
      (entry) => favoriteIdentity(entry) === identity,
    )

    if (saved) {
      // In the old one's place, unless this chat's artifact is already starred.
      if (addSidebarFavorite(userId, teamId, { href: durable, label: saved.label })) {
        moveSidebarFavorite(userId, teamId, favoriteIdentity({ href: durable }), identity)
      }
      removeSidebarFavorite(userId, teamId, identity)
    }
    open(panelConversationPath(teamId, openSessionId, artifactId))

    return
  }
  toast.error(
    t('This favorite doesn’t say which chat it came from'),
    t('Open that chat, show the artifact, then click this favorite again.'),
    {
      action: {
        label: t('Remove from Favorites'),
        onClick: () => removeSidebarFavorite(userId, teamId, identity),
      },
    },
  )
}

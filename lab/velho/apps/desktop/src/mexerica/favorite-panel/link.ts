// Original code for Mexerica (MEP-1759).
// A starred artifact keeps its conversation as `?chat=` on its own page path.
// Not the conversation link: every client reads that one as a pinned chat.
import {
  emptyNavigation,
  navigationFromAppPath,
  pageLocationForNavigation,
} from '../../lib/appRoutes.ts'
import { isFilePreviewId } from '../../lib/filePreviews.ts'
import { ARTIFACT_PAGE, artifactPagePath } from '../../lib/sessionArtifacts.ts'

export type PanelFavorite = { teamId: string; artifactId: string; sessionId: string | null }

/** Ids that read the same in an address, so the server still finds a reserved chat in it. */
const CONVERSATION_ID = /^[\w-]{1,128}$/

export function panelFavoriteHref(
  teamId: string,
  artifactId: string,
  sessionId: string | null | undefined,
): string | null {
  if (!sessionId || !CONVERSATION_ID.test(sessionId) || isFilePreviewId(artifactId)) return null

  return `${artifactPagePath(teamId, artifactId)}?chat=${sessionId}`
}

/** Null for any other page; `sessionId` is null for a favorite saved without its chat. */
export function readPanelFavorite(href: string): PanelFavorite | null {
  const navigation = navigationFromAppPath(href)

  if (navigation?.active !== ARTIFACT_PAGE) return null
  const artifactId = navigation.filter

  if (!artifactId || isFilePreviewId(artifactId)) return null
  const chat = new URLSearchParams(href.split('?')[1]).get('chat')

  return {
    teamId: navigation.scope.teamId,
    artifactId,
    sessionId: chat && CONVERSATION_ID.test(chat) ? chat : null,
  }
}

/** The addresses one favorite may be saved under: its own, then the one without a chat. */
export function favoriteHrefForms(href: string): string[] {
  const panel = readPanelFavorite(href)

  return panel?.sessionId ? [href, artifactPagePath(panel.teamId, panel.artifactId)] : [href]
}

/** The conversation link that opens the artifact's latest version beside its chat. */
export function panelConversationPath(
  teamId: string,
  sessionId: string,
  artifactId: string,
): string {
  return pageLocationForNavigation(
    emptyNavigation({ kind: 'team', teamId }, 'team.agent', {
      agentSessionId: sessionId,
      agentArtifact: { artifactId },
    }),
  ).href
}

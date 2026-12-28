import { useMemo } from 'react'

import { api } from '../../api'

import { resolveChatExternalLink } from './chatExternalLink'
import { buildChatLinkMenuActions } from './chatLinkMenuActions'

import type { ChatLinkMenuDeps } from './chatLinkMenuActions'
import type { ChatLinkMenuActions } from '../../components/agent/chatLinkMenuContext'

export function useChatLinkMenuActions({
  teamId,
  copyLink,
  openExternalLink,
  openNuphosLinkFromChat,
  openNuphosLinkInNewTab,
}: Omit<ChatLinkMenuDeps, 'resolveExternalLink'>): ChatLinkMenuActions {
  return useMemo(
    () =>
      buildChatLinkMenuActions({
        teamId,
        resolveExternalLink: resolveExternalLinkFromApi,
        copyLink,
        openExternalLink,
        openNuphosLinkFromChat,
        openNuphosLinkInNewTab,
      }),
    [copyLink, openExternalLink, openNuphosLinkFromChat, openNuphosLinkInNewTab, teamId],
  )
}

function resolveExternalLinkFromApi(href: string): Promise<string> {
  return resolveChatExternalLink(href, {
    getLinearIssue: api.atlasGetLinearIssue,
    listLinearTeams: api.atlasListLinearTeams,
  })
}

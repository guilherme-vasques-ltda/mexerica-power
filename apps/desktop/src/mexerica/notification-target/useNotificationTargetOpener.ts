// Original clean-room implementation for Mexerica (MEP-1572).
import { useCallback, useEffect, useRef } from 'react'

import { parseClickSeq } from '../../../shared/mexerica/notification-target.ts'
import { selectScope } from '../../app/workspace/store/workspaceState'
import { openChannelAtPost } from '../../components/channels/postJump'
import { jumpToMessage } from '../chat-quote/jumpToMessage'

import { setNotificationLocate } from './locateStore'
import { confirmConversationAccess } from './access'
import { openInboxPage } from './openInboxPage'
import { isForThisAccount, openNotificationTarget } from './openTarget'

import type { WorkspaceStore } from '../../app/workspace/store/workspaceStore'
import type { FocusPayload } from './openTarget'

type Args = {
  teams: readonly { id: string }[]
  teamsLoaded: boolean
  /** The account this window is in, `<user>@<server>`; null when signed out. */
  account: () => string | null
  workspaceStore: WorkspaceStore
  openConversation: (sessionId: string, teamId?: string) => void
  /** The audit log's own locate, which a notification click ends. */
  setAuditChatLocate: (locate: null) => void
}

/**
 * Follows a notification click to its target. Returns whether the click was handled: a click
 * with a click order always is, followed or refused; only a request with none (the dock) is
 * left to the caller. A click before this account's teams are known is refused.
 */
export function useNotificationTargetOpener(args: Args): (payload: FocusPayload) => boolean {
  const { workspaceStore } = args
  const latest = useRef(args)

  useEffect(() => {
    latest.current = args
  })
  const follow = useCallback(
    (payload: FocusPayload) =>
      openNotificationTarget(payload, {
        teams: latest.current.teams,
        currentTeamId: () => selectScope(workspaceStore.getState())?.teamId,
        enterTeam: (teamId) => workspaceStore.actions.enterTeam(teamId),
        openConversation: (sessionId, teamId) => latest.current.openConversation(sessionId, teamId),
        // As the sidebar opens it: on the main page, which a chat, a dock or an empty workspace has.
        openInbox: (teamId) => openInboxPage(workspaceStore, teamId),
        confirmAccess: confirmConversationAccess,
        stillAllowed: (teamId) =>
          isForThisAccount(payload, latest.current.account()) &&
          latest.current.teams.some((team) => team.id === teamId),
        setLocate: (locate) => {
          latest.current.setAuditChatLocate(null)
          setNotificationLocate(locate)
        },
        openChannelAtPost,
        jumpToPost: (postId) => jumpToMessage(postId),
      }),
    [workspaceStore],
  )

  return useCallback(
    (payload: FocusPayload) => {
      // Not a notification click (the dock): the caller opens it as always.
      if (parseClickSeq(payload.clickSeq) === undefined) return false
      // Another account's click, or one before this account's teams are known: refused, and
      // never kept for later.
      if (!isForThisAccount(payload, latest.current.account())) return true
      if (!latest.current.teamsLoaded) return true

      return follow(payload)
    },
    [follow],
  )
}

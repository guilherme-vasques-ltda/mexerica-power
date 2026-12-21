// Original clean-room implementation for Mexerica (MEP-1572).
import { useCallback, useEffect, useRef } from 'react'

import { parseNotificationTarget } from '../../../shared/mexerica/notification-target.ts'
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
 * Follows a notification click to its target. Returns whether the click had one: without a
 * target the caller opens the conversation as it always did. A click that arrives before this
 * account's teams are known waits for them, because the team it names is checked against them.
 */
export function useNotificationTargetOpener(args: Args): (payload: FocusPayload) => boolean {
  const { workspaceStore, teams, teamsLoaded } = args
  const latest = useRef(args)
  const waiting = useRef<FocusPayload | null>(null)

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

  useEffect(() => {
    if (!teamsLoaded || !waiting.current) return
    const payload = waiting.current

    waiting.current = null
    follow(payload)
  }, [teamsLoaded, teams, follow])

  return useCallback(
    (payload: FocusPayload) => {
      // Another account's click is dropped here, whatever window the queue handed it to.
      if (!isForThisAccount(payload, latest.current.account())) return true
      waiting.current = null
      if (latest.current.teamsLoaded) return follow(payload)
      if (!parseNotificationTarget(payload.target)) return false
      waiting.current = payload

      return true
    },
    [follow],
  )
}

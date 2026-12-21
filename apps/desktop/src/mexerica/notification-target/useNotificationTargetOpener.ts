// Original clean-room implementation for Mexerica (MEP-1572).
import { useCallback, useEffect, useRef } from 'react'

import { jumpToMessage } from '../chat-quote/jumpToMessage'
import { openChannelAtPost } from '../../components/channels/postJump'
import { sidebarKeyTabUpdate } from '../../app/workspace/sidebarKeyTabUpdate'
import { selectScope } from '../../app/workspace/store/workspaceState'

import { openNotificationTarget } from './openTarget'
import { parseNotificationTarget } from './target'

import type { FocusPayload } from './openTarget'
import type { WorkspaceStore } from '../../app/workspace/store/workspaceStore'
import type { WorkspaceTabState } from '../../app/workspaceTabState'
import type { JournalChatTarget } from '../../components/agent/JournalPanel'

const NO_MAPS = {
  grafanaInstancesByTeam: {},
  githubInstallationsByTeam: {},
  gitlabBindingsByTeam: {},
  gitlabNamespacesByTeam: {},
}

type Args = {
  teams: readonly { id: string }[]
  teamsLoaded: boolean
  workspaceStore: WorkspaceStore
  openConversation: (sessionId: string, teamId?: string) => void
  updateActiveTab: (updater: (tab: WorkspaceTabState) => WorkspaceTabState) => void
  setAuditChatLocate: (
    locate: { sessionId: string; target: JournalChatTarget; missingNotice?: string } | null,
  ) => void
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
        openInbox: () =>
          latest.current.updateActiveTab((tab) => sidebarKeyTabUpdate('team.inbox', tab, NO_MAPS)),
        setLocate: (locate) => latest.current.setAuditChatLocate(locate),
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
      waiting.current = null
      if (latest.current.teamsLoaded) return follow(payload)
      if (!parseNotificationTarget(payload.target)) return false
      waiting.current = payload

      return true
    },
    [follow],
  )
}

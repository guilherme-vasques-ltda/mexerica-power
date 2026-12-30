import { useCallback, useContext } from 'react'

import { useConversationRead } from '../../components/agent/panel/useConversationRead'
import { WorkspaceTabContext } from '../../hooks/useWorkspaceTab'

import { useUnreadReplyOpening } from './useUnreadReplyOpening'

import type { Tab } from '../../components/agent/panel/model'
import type { RefObject } from 'react'

/** Only opening a visible individual Work starts an automatic positioning attempt. */
export function useReadOpening({
  tab,
  visible,
  searchOpen,
  teamId,
  root,
  intent,
  onLoadEarlier,
  lockScrollToHistory,
  handleScroll,
}: {
  tab: Tab
  visible: boolean
  searchOpen: boolean
  teamId?: string
  root: RefObject<HTMLDivElement | null>
  intent: RefObject<number>
  onLoadEarlier?: () => void
  lockScrollToHistory: (force?: boolean) => void
  handleScroll: () => void
}) {
  const eligible = !tab.unsaved && !tab.readOnly && !tab.foreign && !tab.isBot && !tab.slackThread
  const workspaceTab = useContext(WorkspaceTabContext)
  const lockToUnreadReply = useCallback(() => lockScrollToHistory(true), [lockScrollToHistory])
  const { capture, isAnchoring } = useUnreadReplyOpening({
    sessionId: tab.sessionId,
    root,
    intent,
    blocked: !eligible || searchOpen || !visible || workspaceTab?.isActive === false,
    messages: tab.messages,
    historyBaseIndex: tab.historyBaseIndex ?? 0,
    loadingEarlier: tab.loadingEarlier === true,
    onLoadEarlier,
    lockScrollToHistory: lockToUnreadReply,
  })

  useConversationRead(tab.sessionId, visible, teamId, eligible ? capture : undefined)

  return () => {
    if (!isAnchoring()) handleScroll()
  }
}

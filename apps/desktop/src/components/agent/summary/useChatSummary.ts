import { useMemo, useState } from 'react'

import { useOpenedConversation } from '../../../lib/openedConversation'
import { useTeamChats } from '../../../mexerica/work-tree/useTeamChats'
import { useSessionTransferGroups } from '../panel/useTransferDownloads'

import { findConversation, outputFilesOf } from './chatSummaryModel'

import type { OutputFile } from './chatSummaryModel'
import type { AgentConversation } from '../../../api/agent-types'
import type { TeamChats } from '../../../mexerica/work-tree/useTeamChats'

export type ChatSummary = {
  /** False until the sidebar has listed this team's chats once. */
  loaded: boolean
  conversation: AgentConversation | undefined
  outputs: OutputFile[]
} & Omit<TeamChats, 'own'>

/**
 * Reads what the sidebar and the transcript already loaded: the chat lists the
 * sidebar polls, the chat as the transcript opened it, and the download groups
 * the transcript fetched (only for a chat the viewer may list). Nothing here
 * asks the backend.
 */
export function useChatSummary(sessionId: string, teamId: string): ChatSummary {
  const { own, ...team } = useTeamChats(teamId)
  const opened = useOpenedConversation(sessionId)
  const groups = useSessionTransferGroups(sessionId)
  const lists = useMemo(() => [own ?? []], [own])
  // Expiry is checked against when the panel opened; a group that lapses while
  // it is open still offers its files, and the download says if one is gone.
  const [openedAt] = useState(() => Date.now())

  return {
    loaded: own !== undefined || opened !== undefined,
    conversation: findConversation(sessionId, lists, opened),
    ...team,
    outputs: outputFilesOf(groups, openedAt),
  }
}

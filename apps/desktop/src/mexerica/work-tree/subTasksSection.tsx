import { SubAgentsSection } from '../../components/agent/summary/ChatSummarySubAgents'
import { t } from '../../i18n'

import { buildWorkTree } from './tree'

import type { TeamChats } from './useTeamChats'
import type { RuntimeExecution } from '../../lib/runtimeExecution'
import type { ReactNode } from 'react'

/** The summary's Sub-tasks section; none once a read list holds nothing under this work. */
export function subTasksSection({
  team,
  teamId,
  sessionId,
  userId,
  runtimeStates,
  onOpen,
}: {
  team: Partial<Pick<TeamChats, 'chats' | 'listing' | 'retryListing'>>
  teamId: string
  sessionId: string
  userId: string | undefined
  runtimeStates: ReadonlyMap<string, RuntimeExecution>
  onOpen: (sessionId: string) => void
}): { id: string; title: string; content: ReactNode } | null {
  const { chats = [], listing = 'ready', retryListing } = team
  const nodes = buildWorkTree(sessionId, chats, runtimeStates)

  if (nodes.length === 0 && listing === 'ready') return null

  return {
    id: 'sub-agents',
    title: t('Sub-tasks'),
    content: (
      <SubAgentsSection
        key={`${teamId}:${sessionId}`}
        subAgents={nodes}
        teamId={teamId}
        onOpen={onOpen}
        listing={listing}
        onRetry={retryListing}
        scope={userId ? { userId, teamId, workId: sessionId } : undefined}
      />
    ),
  }
}

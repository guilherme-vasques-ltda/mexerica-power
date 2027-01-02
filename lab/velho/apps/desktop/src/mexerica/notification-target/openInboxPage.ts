// Original clean-room implementation for Mexerica (MEP-1572).
import { sidebarKeyTabUpdate } from '../../app/workspace/sidebarKeyTabUpdate.ts'

import type { WorkspaceStore } from '../../app/workspace/store/workspaceStore.ts'

const NO_MAPS = {
  grafanaInstancesByTeam: {},
  githubInstallationsByTeam: {},
  gitlabBindingsByTeam: {},
  gitlabNamespacesByTeam: {},
}

/** The Inbox on the main page, the way the sidebar opens it: also from an empty workspace or a dock. */
export function openInboxPage(workspaceStore: WorkspaceStore, teamId: string) {
  workspaceStore.actions.openMainPage(teamId, (tab) =>
    sidebarKeyTabUpdate('team.inbox', tab, NO_MAPS),
  )
}

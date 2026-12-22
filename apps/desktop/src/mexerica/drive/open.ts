// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { openInApp } from '../../app/workspace/openInApp.ts'
import { retargetWorkspaceTabToNavigation } from '../../app/workspaceTabFactory.ts'
import { emptyNavigation, pageLocationForNavigation } from '../../lib/appRoutes.ts'

import type { WorkspaceActions } from '../../app/workspace/store/workspaceStore'
import type { NavigationSnapshot } from '../../lib/appRoutes'

/** Opening through the dock would skip the document in main-pane Back/Forward history. */
export function openDrivePage(actions: WorkspaceActions, navigation: NavigationSnapshot) {
  actions.openMainPage(navigation.scope.teamId, (tab) =>
    retargetWorkspaceTabToNavigation(tab, navigation),
  )
}

/** Opens a document, or its Wiki page, in the focused pane: from ⌘K or a saved artifact. */
export function openDriveDocument(teamId: string, id: string, wiki = false): void {
  const page = emptyNavigation({ kind: 'team', teamId }, wiki ? 'team.wiki' : 'team.documents', {
    filter: id,
  })

  openInApp(pageLocationForNavigation(page).href)
}

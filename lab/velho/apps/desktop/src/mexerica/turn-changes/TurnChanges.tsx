// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isTurnChanges } from '../project-workspaces/commands-dock.ts'

import { TurnChangesPanel } from './TurnChangesPanel.tsx'

export function TurnChanges({
  tab,
  team,
  show,
}: {
  tab: { id: string; turnChanges?: { worktreeId: string } }
  team: string | null
  show: boolean
}) {
  if (!team || !isTurnChanges(tab.turnChanges)) return null

  return (
    <TurnChangesPanel
      key={tab.id}
      teamId={team}
      worktreeId={tab.turnChanges.worktreeId}
      visible={show}
    />
  )
}

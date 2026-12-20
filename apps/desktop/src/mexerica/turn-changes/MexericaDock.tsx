// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { SimulatorDockPane } from '../mobile-simulator/SimulatorDockPane.tsx'

import { TurnChanges } from './TurnChanges.tsx'

import type { WorkspaceTabState } from '../../app/workspaceTabState.ts'

const DOCKS = new Set(['team.mobile-simulator', 'team.turn-changes'])

export function MexericaDock({
  tab,
  team,
  show,
}: {
  tab: WorkspaceTabState
  team: string | null
  show: boolean
}) {
  if (tab.active === 'team.mobile-simulator') return <SimulatorDockPane tab={tab} visible={show} />

  return <TurnChanges tab={tab} team={team} show={show} />
}

MexericaDock.handles = (active: string) => DOCKS.has(active)

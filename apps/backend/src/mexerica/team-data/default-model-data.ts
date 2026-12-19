// The team's default model for new Bots, for the registry.
import { eraseTeamDefaultModel } from '../default-model/store'

import type { TeamDataEntry } from './registry'

export const DEFAULT_MODEL_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_team_default_models',
    holds: 'The model new Bots start with when nobody picks one',
    exported: false,
    why: 'It names a connection of the team, and connections are not migrated',
    eraseTeam: eraseTeamDefaultModel,
  },
]

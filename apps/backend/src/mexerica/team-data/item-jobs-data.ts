// Items an automation already handled (MEP-1783), for the registry.
import {
  TRIGGER_ITEMS_COLLECTION,
  eraseTriggerItemsOfAccount,
  eraseTriggerItemsOfTeam,
} from '../item-jobs/store'

import type { TeamDataEntry } from './registry'

export const ITEM_JOBS_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: TRIGGER_ITEMS_COLLECTION,
    holds:
      'The items an automation already handled: each one’s id and version at its source, the job opened for it, dates and what the latest run did with it, never its content',
    exported: false,
    why: 'Automations arrive turned off and their jobs keep other ids on another server, so the first run there starts its own list',
    expiresWithin: 'An item no run has seen for 180 days is removed; all go with their automation',
    eraseTeam: eraseTriggerItemsOfTeam,
    eraseAccount: eraseTriggerItemsOfAccount,
  },
]

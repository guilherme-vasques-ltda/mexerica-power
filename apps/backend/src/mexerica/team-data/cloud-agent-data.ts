// The identities of stock machines, for the registry. A record names no team and no person.
import { CLOUD_AGENT_MACHINES } from '../cloud-agent/store'

import type { TeamDataEntry } from './registry'

export const CLOUD_AGENT_DATA: TeamDataEntry[] = [
  {
    collection: CLOUD_AGENT_MACHINES,
    holds:
      'Each stock machine’s public key, enrollment state, quarantine and last address seen (encrypted)',
    exported: false,
    why: 'Belongs to the server’s operator, not to a team',
    keptBecause: 'A machine names no person and no team',
  },
]

import { setupAloneIndexes } from '../act-alone/store'

import { setupAutonomy } from './autonomy-store'
import { setupAutopilotAudit } from './autopilot-audit'
import { setupAutopilotRules } from './autopilot-rules-store'
import { setupAutopilotSettings } from './autopilot-settings'
import { setupAutopilot } from './autopilot-store'
import { setupBriefIndexes } from './brief-store'
import { grantOwnerConnections } from './connections'
import { setupBergaDispatch } from './dispatch-store'
import { renameStoredTitles, setupBergaIdentity } from './identity'
import { setupBergaProposals } from './proposal-store'
import { setupBergaRoutingIndexes } from './routing-policy'
import { setupSpecialistIndexes } from './specialist/store'

export async function setupBergaIndexes() {
  await Promise.all([
    setupBergaIdentity().then(renameStoredTitles).then(grantOwnerConnections),
    setupAutonomy(),
    setupAloneIndexes(),
    setupAutopilot(),
    setupAutopilotAudit(),
    setupAutopilotRules(),
    setupAutopilotSettings(),
    setupBergaDispatch(),
    setupBergaProposals(),
    setupBergaRoutingIndexes(),
    setupBriefIndexes(),
    setupSpecialistIndexes(),
  ])
}

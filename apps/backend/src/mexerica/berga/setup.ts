import { setupAutonomy } from './autonomy-store'
import { setupAutopilot } from './autopilot-store'
import { setupBriefIndexes } from './brief-store'
import { setupBergaDispatch } from './dispatch-store'
import { setupBergaIdentity } from './identity'
import { setupBergaProposals } from './proposal-store'
import { setupBergaRoutingIndexes } from './routing-policy'

export async function setupBergaIndexes() {
  await Promise.all([
    setupBergaIdentity(),
    setupAutonomy(),
    setupAutopilot(),
    setupBergaDispatch(),
    setupBergaProposals(),
    setupBergaRoutingIndexes(),
    setupBriefIndexes(),
  ])
}

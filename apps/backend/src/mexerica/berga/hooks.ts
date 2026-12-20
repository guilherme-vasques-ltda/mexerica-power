// The native tool server and the scheduler also serve non-BERGA sessions.
// Bind their callbacks when the team routes are mounted, outside the agent module graph.
import type { delegationGuideForBerga } from '../delegation-guide/routes'
import type { bergaBrief } from './brief'
import type {
  dispatchBerga,
  stopBerga,
  listBergaOverviewRequests,
  deliverBergaReport,
  recoverBergaDispatch,
} from './dispatch'
import type { proposeBerga, proposeBergaLoopControl } from './proposals'
import type { catalogBerga } from './routing'
import type { towerPage } from './tower'

type Integration = {
  dispatchBerga: typeof dispatchBerga
  listBergaOverviewRequests: typeof listBergaOverviewRequests
  deliverBergaReport: typeof deliverBergaReport
  recoverBergaDispatch: typeof recoverBergaDispatch
  stopBerga: typeof stopBerga
  proposeBerga: typeof proposeBerga
  proposeBergaLoopControl: typeof proposeBergaLoopControl
  catalogBerga: typeof catalogBerga
  towerPage: typeof towerPage
  bergaBrief: typeof bergaBrief
  /** The delegation guide Berga reads before choosing a Bot (MEP-1304); absent in older wiring. */
  delegationGuide?: typeof delegationGuideForBerga
}
let services: Integration | undefined

export function bindBerga(integration: Integration) {
  services = integration
}

export function berga() {
  if (!services) throw new Error('Berga has not been initialized.')

  return services
}

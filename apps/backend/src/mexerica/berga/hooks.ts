// The native tool server and the scheduler also serve non-BERGA sessions.
// Bind their callbacks when the team routes are mounted, outside the agent module graph.
import type { bergaBrief } from './brief'
import type {
  dispatchBerga,
  stopBerga,
  listBergaRequests,
  deliverBergaReport,
  recoverBergaDispatch,
} from './dispatch'
import type { proposeBerga } from './proposals'
import type { catalogBerga } from './routing'
import type { towerPage } from './tower'

type Integration = {
  dispatchBerga: typeof dispatchBerga
  listBergaRequests: typeof listBergaRequests
  deliverBergaReport: typeof deliverBergaReport
  recoverBergaDispatch: typeof recoverBergaDispatch
  stopBerga: typeof stopBerga
  proposeBerga: typeof proposeBerga
  catalogBerga: typeof catalogBerga
  towerPage: typeof towerPage
  bergaBrief: typeof bergaBrief
}
let services: Integration | undefined

export function bindBerga(integration: Integration) {
  services = integration
}

export function berga() {
  if (!services) throw new Error('BERGA has not been initialized.')

  return services
}

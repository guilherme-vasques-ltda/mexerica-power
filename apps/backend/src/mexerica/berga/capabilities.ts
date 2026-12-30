import { config } from '@/config'

import { delegationGuideCapabilities } from '../delegation-guide/routes'

import { historyCapabilities } from './action-history'
import { directorCapabilities } from './director-routes'
import { bergaFullAccess } from './full-access'

export function bergaCapabilities(pauseCapability: { requestPause?: number }) {
  return {
    berga: 1,
    council: 1,
    missedRequests: 1,
    ...(config.mexericaBergaRequiredReviewer ? { requiredReviewer: 1 } : {}),
    ...(config.mexericaBergaCorrections ? { corrections: 1 } : {}),
    ...pauseCapability,
    autopilot: 1,
    autopilotAssisted: 1,
    autopilotSchedule: 1,
    ...(config.mexericaBergaAutopilot.autonomousEnabled ? { autopilotAuto: 1 } : {}),
    autopilotRules: 1,
    ...historyCapabilities,
    ...(bergaFullAccess() ? { botSections: 1 } : {}),
    ...directorCapabilities(),
    ...delegationGuideCapabilities(),
  }
}

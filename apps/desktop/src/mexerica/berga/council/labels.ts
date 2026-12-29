import { t } from '../../../i18n'

import type {
  CouncilControl,
  CouncilMissingEvidence,
  CouncilStage,
  CouncilStatus,
} from '../../../../shared/mexerica/council'

const statuses: Record<CouncilStatus, () => string> = {
  queued: () => t('Queued'),
  running: () => t('In progress'),
  paused: () => t('Paused'),
  awaiting_evidence: () => t('Waiting for evidence'),
  completed: () => t('Completed'),
  partial: () => t('Partial analysis'),
  failed: () => t('No valid opinions'),
  stopped: () => t('Stopped'),
  expired: () => t('Time limit reached'),
}

const stages: Record<CouncilStage, () => string> = {
  opinion_a: () => t('First opinion'),
  opinion_b: () => t('Second opinion'),
  critic: () => t('Critique'),
  reply_a: () => t('First reply'),
  reply_b: () => t('Second reply'),
  judge: () => t('Comparison'),
}

const actions: Record<CouncilControl, () => string> = {
  pause: () => t('Pause'),
  resume: () => t('Resume'),
  stop: () => t('Stop'),
  finish: () => t('Finish with what arrived'),
}

const missing: Record<CouncilMissingEvidence, () => string> = {
  missing: () => t('Source unavailable'),
  access_denied: () => t('Access denied'),
  stale: () => t('Source out of date'),
  interrupted: () => t('Council check interrupted'),
}

export const councilStatus = (status: CouncilStatus) => statuses[status]()
export const councilStage = (stage: CouncilStage) => stages[stage]()
export const councilAction = (action: CouncilControl) => actions[action]()
export const evidenceMissing = (reason: CouncilMissingEvidence) => missing[reason]()

import { bool } from './env'

export function mexericaSleepReviewConfig() {
  return { enabled: bool('MEXERICA_SLEEP_REVIEW', true) }
}

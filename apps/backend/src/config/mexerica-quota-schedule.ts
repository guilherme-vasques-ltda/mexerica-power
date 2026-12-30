import { bool } from './env'

export function mexericaQuotaScheduleEnabled(): boolean {
  return bool('MEXERICA_QUOTA_SCHEDULE', true)
}

import { bool, boundedInt } from './env'

/**
 * Daily count of connector calls for the management area (MEP-1971): day, account, connector and
 * how many. Off unless set to true; nothing is counted before that.
 */
export function mexericaConnectorUsageConfig() {
  return {
    enabled: bool('MEXERICA_CONNECTOR_USAGE', false),
    retentionDays: boundedInt('MEXERICA_CONNECTOR_USAGE_RETENTION_DAYS', 90, { min: 7, max: 180 }),
  }
}

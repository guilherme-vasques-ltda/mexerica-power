// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { bool } from './env'

/**
 * Berga Autopilot background scheduler. The server loop is enabled by default while each
 * member's schedule remains opt-in; setting this flag to false stops scheduled ticks globally
 * without affecting manual checks or settings management.
 */
export function mexericaBergaAutopilotConfig() {
  return {
    schedulerEnabled: bool('MEXERICA_BERGA_AUTOPILOT_SCHEDULER', true),
  }
}

import { bool } from './env'

/**
 * Automations by place (MEP-1912): one starts when its owner's iPhone arrives somewhere or leaves.
 * On unless set off. Off, none is created or started and the apps hide the choice; the ones already
 * there stay listed, and can still be run by hand, paused and deleted.
 */
export function mexericaPlaceAutomationsEnabled(): boolean {
  return bool('MEXERICA_PLACE_AUTOMATIONS', true)
}

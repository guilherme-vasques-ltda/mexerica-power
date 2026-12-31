import { bool } from './env'

/**
 * Checks by declarative reads (MEP-1574, slice 7): a scheduled gate that reads a short, closed
 * list of the owner's own product data and wakes the Bot only on a match. On unless set to
 * false, which stops new gates and ones already stored.
 */
export function mexericaGateReadsConfig() {
  return {
    personalRoutineReads: bool('MEXERICA_ROUTINE_PERSONAL_READS', false),
    routineReconnect: bool('MEXERICA_ROUTINE_RECONNECT', true),
    peopleDates: bool('MEXERICA_SCHEDULED_PEOPLE_DATES', false),
    enabled: bool('MEXERICA_SCHEDULED_READS_GATES', true),
  }
}

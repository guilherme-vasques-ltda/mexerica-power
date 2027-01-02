import { bool, optionalList } from './env'

/** What works on the destination before a move. On unless set false; a list (`*` is every team)
 *  keeps it to those teams. */
export const mexericaMoveServicesConfig = () => ({
  enabled: bool('MEXERICA_MOVE_SERVICES', true),
  teams: optionalList('MEXERICA_MOVE_SERVICES_TEAMS'),
})

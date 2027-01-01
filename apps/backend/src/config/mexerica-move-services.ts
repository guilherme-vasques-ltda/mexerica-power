import { optionalList } from './env'

/** Teams that see what works on the destination before a move, a pilot. `*` is every team; nobody while empty. */
export const mexericaMoveServicesConfig = () => ({
  teams: optionalList('MEXERICA_MOVE_SERVICES_TEAMS'),
})

import { bool } from './env'

/** An approval its computer never got stays open after a crash, and its yes lets that same call run once (MEP-3160). */
export const mexericaKeptYesEnabled = () => bool('MEXERICA_KEPT_APPROVALS', true)

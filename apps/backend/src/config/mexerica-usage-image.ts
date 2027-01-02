import { bool, optionalList } from './env'

/** The image of a team's last 30 days of use. On unless set false; a list keeps it to those teams. */
export const mexericaUsageImageConfig = () => ({
  enabled: bool('MEXERICA_USAGE_IMAGE', true),
  teams: optionalList('MEXERICA_USAGE_IMAGE_TEAMS'),
})

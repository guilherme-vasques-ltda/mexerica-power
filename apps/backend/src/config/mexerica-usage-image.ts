import { optionalList } from './env'

/** Teams that may prepare the usage image, a pilot. Nobody while it is empty. */
export const mexericaUsageImageConfig = () => ({
  teams: optionalList('MEXERICA_USAGE_IMAGE_TEAMS'),
})

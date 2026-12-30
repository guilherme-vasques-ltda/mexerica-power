import { bool } from './env'

export function mexericaGroupRepliesEnabled() {
  return bool('MEXERICA_GROUP_REPLIES', true)
}

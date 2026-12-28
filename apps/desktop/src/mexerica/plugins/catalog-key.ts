// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Apart from the queries, so another page can ask for the catalog to be read again.
import { queryKeys } from '../../lib/query/keys'

export const pluginsKey = (teamId: string, userId: string) =>
  [...queryKeys.team(teamId), 'native-plugins', userId] as const

export const catalogKey = (teamId: string, userId: string) =>
  [...pluginsKey(teamId, userId), 'catalog'] as const

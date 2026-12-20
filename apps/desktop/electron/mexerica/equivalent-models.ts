import {
  equivalentModelsPath,
  fetchEquivalentModels,
} from '../../shared/mexerica/equivalent-models'
import { call } from '../atlas/client'

import type { EquivalentModelsPatch } from '../../shared/mexerica/equivalent-models'

export const equivalentModelChannels = {
  'mexerica:readEquivalentModels': (_event: unknown, teamId: string) =>
    fetchEquivalentModels(teamId, (path) => call('GET', path, undefined, { timeoutMs: 5000 })),
  'mexerica:saveEquivalentModels': (
    _event: unknown,
    teamId: string,
    patch: EquivalentModelsPatch,
  ) => call('PUT', equivalentModelsPath(teamId), patch, { retry: false }),
}

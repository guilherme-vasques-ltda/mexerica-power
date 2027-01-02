import { fetchModelCatalog } from '../../shared/mexerica/model-catalog.ts'
import { call } from '../atlas/client.ts'

export const modelCatalogChannels = {
  'mexerica:modelCatalog': (_event: unknown, teamId: string) =>
    fetchModelCatalog(teamId, (path) => call('GET', path, undefined, { timeoutMs: 15_000 })),
}

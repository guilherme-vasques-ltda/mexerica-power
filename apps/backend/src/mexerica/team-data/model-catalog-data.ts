import type { TeamDataEntry } from './registry'

export const MODEL_CATALOG_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_model_catalog',
    holds: 'The public list of AI models this server read, refreshed once a day',
    exported: false,
    why: 'A copy of public catalogs, not of a team',
    keptBecause: 'It holds only public model names, sizes and prices, and no team or person data',
  },
]

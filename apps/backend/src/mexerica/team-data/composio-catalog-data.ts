// The catalog copy the server keeps for Connectors: public data, held by no team or person.
import { PLUGINS_BRAND_NAME } from '../brand'

import type { TeamDataEntry } from './registry'

export const COMPOSIO_CATALOG_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_composio_catalog',
    holds: `The ${PLUGINS_BRAND_NAME} catalog this server read, refreshed once a day`,
    exported: false,
    why: 'A copy of a public catalog, not of a team',
    keptBecause: 'It holds only the public list of services and no team or person data',
  },
  {
    collection: 'mexerica_composio_catalog_logos',
    holds: `The logo of each ${PLUGINS_BRAND_NAME} service, read from the provider`,
    exported: false,
    why: 'A copy of public images, not of a team',
    keptBecause: 'It holds only public service logos and no team or person data',
  },
]

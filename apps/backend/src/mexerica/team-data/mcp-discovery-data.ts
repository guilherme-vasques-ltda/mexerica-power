import {
  CATALOG_EXTERNAL_READS,
  eraseCatalogExternalReadsForAccount,
  eraseCatalogExternalReadsForTeam,
} from '../mcp-discovery/external-read'
import {
  DISCOVERY_PRESENTATIONS,
  eraseDiscoveryPresentationsForAccount,
  eraseDiscoveryPresentationsForTeam,
} from '../mcp-discovery/presentation-store'

import type { TeamDataEntry } from './registry'

export const MCP_DISCOVERY_DATA: TeamDataEntry[] = [
  {
    collection: DISCOVERY_PRESENTATIONS,
    holds: 'Short-lived single-use presentation proofs for MCP approval cards',
    exported: false,
    why: 'An approval is bound to the live turn of the source server',
    eraseTeam: eraseDiscoveryPresentationsForTeam,
    eraseAccount: eraseDiscoveryPresentationsForAccount,
    expiresWithin: '2 minutes plus MongoDB TTL cleanup',
  },
  {
    collection: CATALOG_EXTERNAL_READS,
    holds: 'Turn and conversation markers for external MCP data already shown to the model',
    exported: false,
    why: 'The marker gates actions in the source conversation, and contains no remote data',
    eraseTeam: eraseCatalogExternalReadsForTeam,
    eraseAccount: eraseCatalogExternalReadsForAccount,
    expiresWithin: '7 days plus MongoDB TTL cleanup',
  },
]

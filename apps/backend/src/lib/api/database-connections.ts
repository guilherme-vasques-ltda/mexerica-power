import { databaseConnectionCoreOperations } from './database-connections/operations-core'
import { databaseMonitoringAndChangeOperations } from './database-connections/operations-monitoring-changes'

import type { ApiOperation } from './registry'

export {
  databaseConnectionCreateSchema,
  databaseConnectionTestSchema,
  databaseConnectionUpdateSchema,
} from './database-connections/connection-schemas'
export {
  databaseCatalogCollectionQuerySchema,
  databaseCatalogCollectionsQuerySchema,
  databaseCatalogQuerySchema,
  databaseChangeDecisionSchema,
  databaseChangeExecuteSchema,
  databaseChangeRequestCreateSchema,
  databaseChangeRequestListSchema,
  databaseChangeRequestUpdateSchema,
  databaseMongoReadQuerySchema,
  databaseMonitoringHistoryQuerySchema,
  databaseQueryAuditListSchema,
} from './database-connections/request-schemas'

export const databaseConnectionApiOperations = [
  ...databaseConnectionCoreOperations,
  ...databaseMonitoringAndChangeOperations,
] satisfies readonly ApiOperation[]

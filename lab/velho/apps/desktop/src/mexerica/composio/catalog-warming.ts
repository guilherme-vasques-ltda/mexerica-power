import { parseAtlasError } from '../../api/errors.ts'
import { retryRead } from '../../lib/query/client.ts'

const warming = (error: unknown) => parseAtlasError(error).code === 'composio_catalog_warming'

/**
 * A server preparing its first copy of the catalog answers that it is warming: ask again every
 * 10 seconds for 3 minutes, the grid showing it is loading meanwhile, instead of an empty list.
 */
export const warmingRetry = {
  retry: (failures: number, error: unknown) =>
    warming(error) ? failures < 18 : retryRead(failures, error),
  retryDelay: (failures: number, error: unknown) =>
    warming(error) ? 10_000 : Math.min(1000 * 2 ** failures, 30_000),
}

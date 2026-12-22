import { AppError } from '@/lib/errors'

// Why a Mexerica Plugins action did not run when its declared arguments are not known. None names
// the action: a 5xx message with a name in capitals is replaced as if it were a server setting.

export const schemaUnavailable = () =>
  new AppError(
    502,
    'tool_schema_unavailable',
    'Could not fetch the arguments this tool takes; nothing was run, so it is safe to retry',
  )

/** The provider answered without the list: asking again may never help, so no retry is suggested. */
export const schemaMissing = () =>
  new AppError(
    422,
    'tool_schema_missing',
    'This action is not available right now: the provider does not say which arguments it takes. Nothing was run; tell the person instead of trying again',
  )

export const provenanceSchemaUnavailable = () =>
  new AppError(
    503,
    'provenance_schema_unavailable',
    'Could not check the arguments this action takes, so nothing was run',
  )

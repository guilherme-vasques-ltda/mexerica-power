import type { ConfigSnapshot } from '../../components/agent/panel/sessionConfigSync.ts'
import type { RuntimeExecution } from '../../lib/runtimeExecution.ts'

export type ContextControl = Pick<
  ConfigSnapshot,
  'data' | 'queued' | 'saving' | 'error' | 'writeError'
>

function confirmedModel(config: ContextControl) {
  if (
    config.saving ||
    config.queued?.length ||
    config.error ||
    config.writeError ||
    config.data?.status !== 'ready'
  )
    return

  return config.data.options.find((item) => item.kind === 'model')?.currentValue
}

function validReading(usage: NonNullable<RuntimeExecution['contextUsage']>) {
  return (
    Number.isSafeInteger(usage.usedTokens) &&
    Number.isSafeInteger(usage.limitTokens) &&
    usage.usedTokens >= 0 &&
    usage.limitTokens > 0 &&
    usage.usedTokens <= usage.limitTokens
  )
}

/** Match the last successful reply to the session's confirmed model, including after a move. */
export function currentContextUsage(runtime: RuntimeExecution | undefined, config: ContextControl) {
  if (
    runtime?.schemaVersion !== 2 ||
    runtime.state !== 'idle' ||
    runtime.phase !== 'idle' ||
    !runtime.epoch ||
    !runtime.providerEpoch
  )
    return

  const usage = runtime.contextUsage
  const model = confirmedModel(config)

  if (model && usage?.model === model && validReading(usage)) return usage
}

export type ContextUsageReading = Omit<NonNullable<RuntimeExecution['contextUsage']>, 'model'>

export type ContextUsageRow = {
  id: 'total' | 'freshTokens' | 'cacheReadTokens' | 'cacheWriteTokens' | 'outputTokens'
  value: string
}

const DETAIL_ROWS = ['freshTokens', 'cacheReadTokens', 'cacheWriteTokens', 'outputTokens'] as const

const count = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

/** Some of the reply's counts came, but not all: the provider leaves the others out. */
export function contextUsageIsPartial(usage: ContextUsageReading) {
  const reported = DETAIL_ROWS.filter((id) => count(usage[id])).length

  return reported > 0 && reported < DETAIL_ROWS.length
}

/** The meter's detail lines: the total, then each count the provider reported, none invented. */
export function contextUsageRows(usage: ContextUsageReading, locale: string): ContextUsageRow[] {
  const format = (value: number) => value.toLocaleString(locale)

  return [
    { id: 'total', value: format(usage.usedTokens) },
    ...DETAIL_ROWS.flatMap((id) => {
      const value = usage[id]

      return count(value) ? [{ id, value: format(value) }] : []
    }),
  ]
}

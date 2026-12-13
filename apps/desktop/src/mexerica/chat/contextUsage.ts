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

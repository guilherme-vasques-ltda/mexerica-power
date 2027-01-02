import { failed, functionOutput } from './grok-responses-wire.ts'

import type { ToolCheckpoint, ToolDispatch, ToolOutcome } from './tool-exchange-contract.ts'
import type { ToolTurn } from './tool-exchange.ts'

export type GrokCall = { checkpoint: ToolCheckpoint; prepared?: ToolDispatch }
export type GrokBatch = { input: Record<string, unknown>[]; calls: GrokCall[] }
export type ReconcileGrokCall = (
  checkpoint: ToolCheckpoint,
  signal: AbortSignal,
) => Promise<ToolOutcome | undefined>

async function result(
  exchange: ToolTurn,
  item: GrokCall,
  signal: AbortSignal,
  reconcile?: ReconcileGrokCall,
) {
  const checkpoint = item.checkpoint
  const prepared = item.prepared

  item.prepared = undefined
  try {
    if (prepared) return await exchange.dispatch(prepared)
    const pending = exchange.resume(checkpoint)

    if (pending.next === 'reuse') return pending.outcome
    if (pending.next === 'revalidate') return await exchange.dispatch(pending.dispatch)
    const outcome = await reconcile?.(structuredClone(checkpoint), signal)

    if (!outcome) throw failed()

    return exchange.reconcile(checkpoint, outcome)
  } finally {
    item.checkpoint = exchange.checkpoint(checkpoint)
  }
}

export async function replayGrokInput(
  user: Record<string, unknown>,
  batches: readonly GrokBatch[],
  exchange: ToolTurn,
  {
    signal,
    check,
    reconcile,
  }: {
    signal: AbortSignal
    check: () => void
    reconcile?: ReconcileGrokCall
  },
) {
  const input = [user]

  for (const batch of batches) {
    input.push(...batch.input)
    for (const item of batch.calls) {
      check()
      input.push(functionOutput(await result(exchange, item, signal, reconcile)))
    }
  }

  return input
}

export function revalidateReplay(exchange: ToolTurn, batches: readonly GrokBatch[]) {
  for (const { calls } of batches)
    for (const item of calls) if (exchange.resume(item.checkpoint).next !== 'reuse') throw failed()
}

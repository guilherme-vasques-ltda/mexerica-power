import { startAgentSweep } from './agent-sweep'
import { startBellSweep } from './bell'

type SweepOptions = Parameters<typeof startBellSweep>[0] & Parameters<typeof startAgentSweep>[0]

/** The external Bots' background work: Grok's notices and the Capy and Devin chats. */
export function startBridgeSweeps(options: SweepOptions): () => void {
  const stops = [startBellSweep(options), startAgentSweep(options)]

  return () => {
    for (const stop of stops) stop()
  }
}

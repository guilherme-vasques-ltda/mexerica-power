import type { LocalAgentProvider } from '../../api/local-agent-providers.ts'

/**
 * 'manual' is an engine the app does not update: it has no command of its own, or a desktop app or
 * another package manager keeps it. 'failed' lasts until the next try works. 'unsupported' is an engine
 * version the app cannot use (OpenCode 2): it is left as it is.
 */
export type EngineUpdateStatus = 'current' | 'updating' | 'failed' | 'manual' | 'unsupported'

export type EngineUpdateEntry = {
  provider: LocalAgentProvider
  name: string
  version?: string
  /** When the version last changed here, as an ISO date. */
  updatedAt?: string
  /** When the app last looked, as an ISO date. */
  checkedAt?: string
  status: EngineUpdateStatus
}

export type EngineUpdatesState = {
  enabled: boolean
  /** A check is running now. */
  checking: boolean
  engines: EngineUpdateEntry[]
}

export const EMPTY_ENGINE_UPDATES: EngineUpdatesState = {
  enabled: true,
  checking: false,
  engines: [],
}

/** The bridge calls the engine updates add to the Desktop window API. */
export type EngineUpdatesWindowApi = {
  mexericaEngineUpdates(): Promise<EngineUpdatesState>
  mexericaEngineUpdatesEnable(enabled: boolean): Promise<EngineUpdatesState>
  /** Tries again now: one engine, or every one that failed. */
  mexericaEngineUpdatesRetry(provider?: LocalAgentProvider): Promise<EngineUpdatesState>
  onMexericaEngineUpdates(cb: (state: EngineUpdatesState) => void): () => void
}

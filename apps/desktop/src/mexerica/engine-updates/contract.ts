import type { LocalAgentProvider } from '../../api/local-agent-providers.ts'

/**
 * 'manual' is an engine the app does not update: it has no command of its own, or a desktop app or
 * another package manager keeps it. 'failed' lasts until the next try works.
 */
export type EngineUpdateStatus = 'current' | 'updating' | 'failed' | 'manual'

/** Safe, translatable reason category for a failed update; raw output stays in logs. */
export type EngineUpdateErrorKind =
  'permission' | 'network' | 'timeout' | 'node_missing' | 'unknown'

export type EngineUpdateEntry = {
  provider: LocalAgentProvider
  name: string
  version?: string
  /** When the version last changed here, as an ISO date. */
  updatedAt?: string
  /** When the app last looked, as an ISO date. */
  checkedAt?: string
  /** Classified cause of the latest failed update attempt. */
  errorKind?: EngineUpdateErrorKind
  status: EngineUpdateStatus
}

export type EngineUpdatesState = {
  enabled: boolean
  /** A check is running now. */
  checking: boolean
  /** The app is looking for the engines now, without updating them. */
  scanning: boolean
  /** When the app last looked for the engines, as an ISO date. */
  scannedAt?: string
  engines: EngineUpdateEntry[]
  /** The programs in use from Homebrew's folders on a Mac, which the app does not update. */
  homebrew?: string[]
}

export const EMPTY_ENGINE_UPDATES: EngineUpdatesState = {
  enabled: true,
  checking: false,
  scanning: false,
  engines: [],
}

/** The bridge calls the engine updates add to the Desktop window API. */
export type EngineUpdatesWindowApi = {
  mexericaEngineUpdates(): Promise<EngineUpdatesState>
  mexericaEngineUpdatesEnable(enabled: boolean): Promise<EngineUpdatesState>
  /** Looks for the engines on this computer now, updating none. */
  mexericaEngineUpdatesScan(): Promise<EngineUpdatesState>
  /** Tries again now: one engine, or every one that failed. */
  mexericaEngineUpdatesRetry(provider?: LocalAgentProvider): Promise<EngineUpdatesState>
  onMexericaEngineUpdates(cb: (state: EngineUpdatesState) => void): () => void
}

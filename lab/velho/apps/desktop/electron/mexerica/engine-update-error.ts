// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ANSI } from './engine-update-run.ts'

import type { LocalAgentProvider } from '../main/local-runtime/providers.ts'

// Structural shapes kept local so this helper adds no electron->src edge;
// `engine-updates.ts` checks both against `src/mexerica/engine-updates/contract.ts`.
type ErrorKind = 'permission' | 'network' | 'timeout' | 'node_missing' | 'unknown'
type Status = 'current' | 'updating' | 'failed' | 'manual'

/**
 * Maps a raw updater error to a safe, translatable category for the UI.
 * Raw stderr and local paths stay in `console.warn` and never cross IPC.
 */
export function classifyEngineUpdateError(error: unknown): ErrorKind {
  let raw = ''

  if (error instanceof Error) raw = error.message
  else if (typeof error === 'string') raw = error
  const text = raw.replaceAll(ANSI, '')

  if (/\b(?:EACCES|EPERM|permission denied|access is denied)\b/iu.test(text)) return 'permission'
  if (
    /\b(?:ENOTFOUND|ETIMEDOUT|ECONNRESET|ECONNREFUSED|EAI_AGAIN|fetch failed|network)\b/iu.test(
      text,
    )
  )
    return 'network'
  if (/\b(?:timed out|timeout|killed|SIGTERM|SIGKILL)\b/iu.test(text)) return 'timeout'
  if (/install node\.js|\bnode\b.*\bnot found\b|\bnpm\b.*\bnot found\b/iu.test(text))
    return 'node_missing'

  return 'unknown'
}

/** Projects one persisted engine row together with its current status and failure kind. */
export function toEngineUpdateEntry(
  name: string,
  entry: {
    name?: string
    version?: string
    updatedAt?: string
    checkedAt?: string
    manual?: true
  },
  statuses: ReadonlyMap<LocalAgentProvider, Status>,
  failures: ReadonlyMap<LocalAgentProvider, ErrorKind>,
): {
  provider: LocalAgentProvider
  name: string
  version?: string
  updatedAt?: string
  checkedAt?: string
  errorKind?: ErrorKind
  status: Status
} {
  const provider = name as LocalAgentProvider
  const status = statuses.get(provider) ?? (entry.manual ? 'manual' : 'current')
  const errorKind = status === 'failed' ? failures.get(provider) : undefined

  return {
    provider,
    name: entry.name ?? name,
    ...(entry.version ? { version: entry.version } : {}),
    ...(entry.updatedAt ? { updatedAt: entry.updatedAt } : {}),
    ...(entry.checkedAt ? { checkedAt: entry.checkedAt } : {}),
    ...(errorKind ? { errorKind } : {}),
    status,
  }
}

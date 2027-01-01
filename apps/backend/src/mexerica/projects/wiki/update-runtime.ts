// Which of the Wiki owner's own AIs runs an update: only their own computer, never shared, and
// only one that can prove a turn has no tools. Offline simply waits for later.
import {
  listOwnLocalRuntimes,
  resolveLocalRuntimeEndpoint,
} from '@/lib/claude-code-preview/local-runtime-catalog'
import { AppError } from '@/lib/errors'
import { answersWithoutTools } from '@/mexerica/own-ai-answer'

import type { WikiDoc } from './schema'
import type { OpenAbProvider } from '@/lib/claude-code-preview/runtime-provider'
import type { TeamRuntimeEndpoint } from '@/lib/claude-code-preview/team-openab-runtime'

export type RuntimeCatalogDeps = {
  runtimes: typeof listOwnLocalRuntimes
  endpoint: typeof resolveLocalRuntimeEndpoint
}

export const wikiRuntimeDeps: RuntimeCatalogDeps = {
  runtimes: listOwnLocalRuntimes,
  endpoint: resolveLocalRuntimeEndpoint,
}

export type RuntimeTarget =
  | { kind: 'target'; provider: OpenAbProvider; endpoint: TeamRuntimeEndpoint; model?: string }
  | { kind: 'defer' }
  | { kind: 'failed'; code: string }

export async function wikiRuntimeTarget(
  wiki: WikiDoc,
  teamId: string,
  deps: RuntimeCatalogDeps = wikiRuntimeDeps,
): Promise<RuntimeTarget> {
  const runtimeId = wiki.auto.runtimeId
  const userId = wiki.auto.userId

  if (!runtimeId) return { kind: 'failed', code: 'runtime_missing' }
  let instances

  try {
    instances = await deps.runtimes(teamId, userId)
  } catch {
    return { kind: 'defer' }
  }
  const found = instances.find(
    (instance) =>
      instance.id === runtimeId && instance.local.ownerUserId === userId && !instance.local.shared,
  )

  if (!found) return { kind: 'failed', code: 'runtime_unavailable' }
  if (!answersWithoutTools(found.provider)) return { kind: 'failed', code: 'runtime_unsupported' }
  if (!found.local.online || found.local.signedIn === false || found.local.probeError)
    return { kind: 'defer' }
  // Plain writing, many pages long: on Claude Code, Sonnet does it unless someone chose otherwise.
  const model = wiki.auto.model ?? (found.provider === 'claude-code' ? 'sonnet' : undefined)

  try {
    const endpoint = await deps.endpoint(teamId, runtimeId, userId, 'transport')

    return {
      kind: 'target',
      provider: found.provider,
      endpoint,
      ...(model ? { model } : {}),
    }
  } catch (error) {
    if (error instanceof AppError && error.code === 'runtime_offline') return { kind: 'defer' }
    if (error instanceof AppError && error.status >= 500) return { kind: 'defer' }

    return { kind: 'failed', code: 'runtime_unavailable' }
  }
}

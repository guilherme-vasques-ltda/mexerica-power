import { GMAIL_ID, WHATSAPP_ID } from './registry'

import type { Scope } from '../contract'
import type { Registry } from './registry'
import type { PluginKind, PluginOrigin } from '@mexerica/plugin-sdk'

export type ProjectionState = 'available' | 'unavailable' | 'error'

export type PluginProjection = {
  id: string
  name: string
  description: string
  version: string
  origin: PluginOrigin
  kind: PluginKind[]
  state: ProjectionState
}

/** Read-only views of the state that already exists. A source that throws marks only its own item. */
export type Sources = {
  delegations(scope: Scope): readonly string[]
  whatsapp(): unknown
  /** Whether this person has a Gmail account connected in this team. */
  gmail(scope: Scope): Promise<boolean>
}

const DELEGATION_PREFIX = 'mexerica.'

async function stateOf(
  id: string,
  kind: PluginKind[],
  scope: Scope,
  sources: Sources,
): Promise<ProjectionState> {
  if (kind.includes('delegation')) {
    return sources.delegations(scope).includes(id.slice(DELEGATION_PREFIX.length))
      ? 'available'
      : 'unavailable'
  }
  if (id === WHATSAPP_ID) return sources.whatsapp() ? 'available' : 'unavailable'
  if (id === GMAIL_ID) return (await sources.gmail(scope)) ? 'available' : 'unavailable'

  return 'unavailable'
}

export function projectPlugins(
  registry: Registry,
  scope: Scope,
  sources: Sources,
): Promise<PluginProjection[]> {
  const project = async (entry: Registry['entries'][number]): Promise<PluginProjection> => {
    let state: ProjectionState

    try {
      state = await stateOf(entry.id, entry.kind, scope, sources)
    } catch {
      state = 'error'
    }

    return {
      id: entry.id,
      name: entry.name,
      description: entry.description,
      version: entry.version,
      origin: entry.origin,
      kind: entry.kind,
      state,
    }
  }

  return Promise.all(registry.entries.map(project))
}

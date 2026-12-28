import { MAIL_ID } from '../../mail/manifest'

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
  /** Whether this person turned E-mail on in this team; null when the server has no E-mail. */
  mail(scope: Scope): Promise<boolean | null>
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

/** E-mail is left out of a server that has none. Its line is the app's own, in the person's
 *  language: an app that does not know the plugin yet shows no line rather than an English one. */
async function projectMail(
  entry: Registry['entries'][number],
  scope: Scope,
  sources: Sources,
): Promise<PluginProjection | null> {
  let state: ProjectionState

  try {
    const active = await sources.mail(scope)

    if (active === null) return null
    state = active ? 'available' : 'unavailable'
  } catch {
    state = 'error'
  }

  return { ...viewOf(entry), description: '', state }
}

const viewOf = (entry: Registry['entries'][number]) => ({
  id: entry.id,
  name: entry.name,
  description: entry.description,
  version: entry.version,
  origin: entry.origin,
  kind: entry.kind,
})

export async function projectPlugins(
  registry: Registry,
  scope: Scope,
  sources: Sources,
): Promise<PluginProjection[]> {
  const project = async (entry: Registry['entries'][number]) => {
    if (entry.id === MAIL_ID) return projectMail(entry, scope, sources)
    let state: ProjectionState

    try {
      state = await stateOf(entry.id, entry.kind, scope, sources)
    } catch {
      state = 'error'
    }

    return { ...viewOf(entry), state }
  }
  const list = await Promise.all(registry.entries.map(project))

  return list.filter((item) => item !== null)
}

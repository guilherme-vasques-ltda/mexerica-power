import { decide } from './policy'

import type { Action, AuthContext, PolicyDeps } from './policy'

type Options = {
  enabled: () => boolean
  store: PolicyDeps['store']
  /** The plugins that predate the platform, whose own policy stays the authority. */
  ids: Iterable<string>
  action: Action
  instanceId?: string
}

/** Answers whether the platform has switched this plugin off for the asker. */
export type Restriction = (auth: AuthContext, pluginId: string) => Promise<boolean>

export const LEGACY_INSTANCE = 'default'

/**
 * The restrictive overlay every legacy plugin shares: it only ever takes something away. With the
 * platform off nothing is read and nothing is restricted; with it on, a record switching the
 * plugin off for the team, the person, the Bot or the channel, or any failure to read one, does.
 */
export function createLegacyOverlay({
  enabled,
  store,
  ids,
  action,
  instanceId = LEGACY_INSTANCE,
}: Options): Restriction {
  const deps: PolicyDeps = {
    store,
    manifests: () => undefined,
    serverAllows: () => true,
    legacy: { ids: new Set(ids), decide: () => true },
  }

  return async (auth, pluginId) => {
    if (!enabled()) return false

    return !(await decide(deps, auth, { pluginId, instanceId, action })).allow
  }
}

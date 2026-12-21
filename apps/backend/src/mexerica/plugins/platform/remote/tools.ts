import { declarationFingerprint } from '../policy'
import { createPlatformTools } from '../tools'

import type { PlatformToolsDeps } from '../tools'
import type { ReviewedRemote } from './manifest'
import type { RemoteMediator } from './transport'

export type RemoteToolsDeps = Omit<PlatformToolsDeps, 'manifests' | 'invoke'> & {
  mediator: RemoteMediator
  /** The packages a team approved. A manifest the team did not approve is never offered. */
  approved: (teamId: string) => ReviewedRemote[]
}

/**
 * Remote tools use the same explicit grant and single-use approval as every other plugin tool. A
 * write or send tool always asks (the review refuses `approval: false` on them). Without a transport
 * nothing is offered and nothing is called.
 */
export function createRemoteTools(deps: RemoteToolsDeps) {
  const { mediator, approved, ...rest } = deps

  return createPlatformTools({
    ...rest,
    manifests: (teamId) =>
      mediator.availability().available ? approved(teamId).map((r) => r.manifest) : [],
    fingerprint: (teamId, manifest) =>
      approved(teamId).find((r) => r.manifest.id === manifest.id)?.fingerprint ??
      declarationFingerprint(manifest),
    invoke: async (pluginId, _instanceId, teamId, tool, input) => {
      const outcome = await mediator.call(teamId, pluginId, tool, input)

      if (!outcome.ok) throw new Error(outcome.reason)

      return outcome.data
    },
  })
}

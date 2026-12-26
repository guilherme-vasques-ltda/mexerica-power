import { listOwnLocalRuntimes } from '@/lib/claude-code-preview/local-runtime-catalog'
import { ENGINE } from '@/mexerica/engine/report'

import type { ReplyPreferences } from './preferences'

import type { LocalRuntimeInstance } from '@/lib/claude-code-preview/local-runtime-catalog'

export type ReplyAi = 'ready' | 'unsupported' | 'missing'

/** A key the person connected, never a teammate's, a managed profile or a subscription. */
export function eligible(instance: LocalRuntimeInstance, userId: string) {
  const { local, provider } = instance

  return (
    provider === ENGINE &&
    local.ownerUserId === userId &&
    !local.shared &&
    !local.engine?.profileMissing &&
    local.engine?.kind !== 'managed' &&
    local.signedIn !== false
  )
}

function names(instance: LocalRuntimeInstance) {
  const engine = instance.local.engine
  const result = new Set(engine?.models)

  if (engine?.model) result.add(engine.model)

  return result
}

export function supports(instance: LocalRuntimeInstance, pick: ReplyPreferences['selection']) {
  return pick && instance.id === pick.runtimeId && names(instance).has(pick.model)
}

export async function replyCatalog(
  teamId: string,
  userId: string,
  list: typeof listOwnLocalRuntimes = listOwnLocalRuntimes,
) {
  const connected = (await list(teamId, userId)).filter(
    ({ local }) => local.ownerUserId === userId && !local.shared && local.signedIn !== false,
  )
  const usable = connected.filter((one) => eligible(one, userId))
  const ai: ReplyAi = usable.length ? 'ready' : connected.length ? 'unsupported' : 'missing'
  const models = usable.flatMap((instance) => {
    const { agentLabel, deviceLabel } = instance.local
    const label = [agentLabel, deviceLabel].filter(Boolean).join(' · ') || instance.label

    return Array.from(names(instance), (model) => ({
      runtimeId: instance.id,
      model,
      label: [label, model].filter(Boolean).join(' · '),
    }))
  })

  return { ai, models }
}

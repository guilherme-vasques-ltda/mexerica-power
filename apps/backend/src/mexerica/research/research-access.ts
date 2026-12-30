import type { ResearchRunDeps } from './run'
import type { StorageBot } from '@/mexerica/bot-storage/bots'

/** The service in use for this Bot now, with its key; or why there is none. */
export async function researchAccess(
  deps: Pick<ResearchRunDeps, 'choices' | 'keys' | 'deletionPending'>,
  bot: StorageBot,
) {
  const choice = await deps.choices.read(bot.userId)

  if (!choice.active) return 'research_off'
  if (!choice.bots[choice.active].includes(bot.sessionId)) return 'research_not_allowed'
  const key = await deps.keys.get(bot.userId, choice.active)

  if (key?.status !== 'ok') return 'research_key_missing'
  // Asked last, so a request that lands while the key is read still stops the call.
  if (await deps.deletionPending(bot.userId)) return 'research_off'

  return {
    service: choice.active,
    revision: choice.revision,
    grantRevision: choice.grantRevision,
    key,
  }
}

export type ResearchAccess = Exclude<Awaited<ReturnType<typeof researchAccess>>, string>

export type ResearchAccessPin = {
  service: ResearchAccess['service']
  revision: string
  grantRevision?: string
  keyRevision: string
}

export function accessPin(access: ResearchAccess): ResearchAccessPin {
  return {
    service: access.service,
    revision: access.revision,
    ...(access.grantRevision && { grantRevision: access.grantRevision }),
    keyRevision: access.key.revision,
  }
}

export function matchesAccess(access: ResearchAccess, pin: ResearchAccessPin): boolean {
  return (
    access.service === pin.service &&
    access.revision === pin.revision &&
    (access.grantRevision ?? null) === (pin.grantRevision ?? null) &&
    access.key.revision === pin.keyRevision
  )
}

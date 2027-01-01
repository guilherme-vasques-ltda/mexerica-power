import { redactSecretsSync } from '@/lib/secrets/scan'

import { publicSource } from './services'
import { accessPin, matchesAccess, researchAccess } from './research-access'
import { runResearch } from './run'

import type { ResearchAccessPin } from './research-access'
import type { ResearchRefusal, ResearchRunDeps, ResearchSourceView } from './run'
import type { ResearchTurn } from './store'
import type { StorageBot } from '@/mexerica/bot-storage/bots'

/** Keep this server-side with the workflow that owns and limits its reads. */
export type PageReadingPin = {
  url: string
  bot: StorageBot
  access: ResearchAccessPin
}

type Receipt = { checkedAt: string; calls: 0 | 1; usageUnknown?: true }
export type PinnedPageReading =
  | ({ status: 'read'; source: ResearchSourceView; text: string; truncated: boolean } & Receipt)
  | ({ status: 'unavailable'; reason: ResearchRefusal } & Receipt)

export async function pinPageReading(
  deps: ResearchRunDeps,
  bot: StorageBot,
  url: string,
): Promise<PageReadingPin | null> {
  if (!deps.settings().enabled) return null
  const source = publicSource(url, deps.policy())
  const access = await researchAccess(deps, bot)

  if (!source || typeof access === 'string' || redactSecretsSync(source.url) !== source.url)
    return null
  const key = deps.sealer.open(access.key.secret)

  if (key && source.url.includes(key)) return null

  return { url: source.url, bot, access: accessPin(access) }
}

export async function canReadPinnedPage(
  deps: ResearchRunDeps,
  bot: StorageBot,
  pin: PageReadingPin,
): Promise<boolean> {
  if (
    !deps.settings().enabled ||
    pin.bot.teamId !== bot.teamId ||
    pin.bot.userId !== bot.userId ||
    pin.bot.sessionId !== bot.sessionId ||
    !publicSource(pin.url, deps.policy())
  )
    return false
  const access = await researchAccess(deps, bot)

  return typeof access !== 'string' && matchesAccess(access, pin.access)
}

/**
 * Read only the fixed URL on the fixed service. The caller owns idempotency and supplies the
 * private-access check, which is repeated at provider admission and before the receipt is used.
 */
export async function readPinnedPage(
  deps: ResearchRunDeps,
  bot: StorageBot,
  turn: ResearchTurn,
  pin: PageReadingPin,
  authorize: () => Promise<boolean>,
): Promise<PinnedPageReading> {
  let calls: 0 | 1 = 0
  let usageUnknown = false
  const receipt = (): Receipt => ({
    checkedAt: deps.now().toISOString(),
    calls,
    ...(usageUnknown && { usageUnknown: true }),
  })

  try {
    if (!(await authorize()) || !(await canReadPinnedPage(deps, bot, pin)))
      return { status: 'unavailable', reason: 'research_changed', ...receipt() }
    const outcome = await runResearch(
      deps,
      bot,
      turn,
      { kind: 'read', url: pin.url },
      {
        pin: pin.access,
        authorize,
        onUsage: (count) => {
          usageUnknown = count === undefined
          calls = count ?? 0
        },
      },
    )

    if (!outcome.ok) return { status: 'unavailable', reason: outcome.code, ...receipt() }
    const [source] = outcome.answer.sources

    if (source?.url === pin.url && outcome.answer.text?.trim())
      return {
        status: 'read',
        source,
        text: outcome.answer.text,
        truncated: Boolean(outcome.answer.truncated),
        ...receipt(),
      }
  } catch {
    return { status: 'unavailable', reason: 'research_unavailable', ...receipt() }
  }

  return { status: 'unavailable', reason: 'research_unavailable', ...receipt() }
}

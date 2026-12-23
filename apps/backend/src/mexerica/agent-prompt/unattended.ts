import { config } from '@/config'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { triggerIdOf } from '@/lib/agent/trigger-missed-runs'

import { newsOnlyRole } from '@/mexerica/news-only/prompt'

import { unattendedRole } from './roles'

const fromTrigger = (metadata: unknown) => {
  const parsed = parseMessageMetadata(metadata)

  return (
    parsed !== undefined && triggerIdOf({ source: parsed.source, metadata: parsed }) !== undefined
  )
}

/**
 * A turn's lead, with the unattended role ahead of it when every message the turn delivers
 * (its inputs and the queue it carries) is an automation's fire.
 * Scheduled work is left out on purpose: only a trigger's fire counts.
 */
export function withUnattendedRun(
  lead: string | undefined,
  origin: string,
  inputs: readonly { metadata?: unknown }[],
  newsOnly = false,
): string | undefined {
  const news = newsOnly ? newsOnlyRole() : undefined

  if (
    !config.mexericaAgentCorePrompt ||
    origin !== 'trigger' ||
    inputs.length === 0 ||
    !inputs.every((input) => fromTrigger(input.metadata))
  )
    return [news, lead].filter(Boolean).join('\n\n') || undefined

  return [unattendedRole(newsOnly), news, lead].filter(Boolean).join('\n\n')
}

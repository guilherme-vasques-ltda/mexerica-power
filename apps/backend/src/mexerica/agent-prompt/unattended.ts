import { config } from '@/config'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { triggerIdOf } from '@/lib/agent/trigger-missed-runs'

import { unattendedRole } from './roles'

const fromTrigger = (metadata: unknown) => {
  const parsed = parseMessageMetadata(metadata)

  return (
    parsed !== undefined && triggerIdOf({ source: parsed.source, metadata: parsed }) !== undefined
  )
}

/** A turn's lead, with the unattended role ahead of it when every input is an automation's fire. */
export function withUnattendedRun(
  lead: string | undefined,
  origin: string,
  inputs: readonly { metadata?: unknown }[],
): string | undefined {
  if (
    !config.mexericaAgentCorePrompt ||
    origin !== 'trigger' ||
    inputs.length === 0 ||
    !inputs.every((input) => fromTrigger(input.metadata))
  )
    return lead

  return [unattendedRole(), lead].filter(Boolean).join('\n\n')
}

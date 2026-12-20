// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// MEP-1467: a model the provider retires is announced in the composer, only where the chat
// really goes straight to the Anthropic API. Gateways and look-alike addresses say nothing.
import { anthropicChatRetirement } from '../../../shared/mexerica/anthropic-retirement.ts'

import type { SessionConfigOption } from '../../api/session-config-types'
import type { LocalEngine } from '../engine/contract'

type Selection = { configId: string; value: string }

/** The Anthropic card made on this computer, which is only saved with Anthropic's own address. */
export function isDirectAnthropic(offer: LocalEngine | null | undefined, runtimeId?: string) {
  const profile = runtimeId ? offer?.profiles.find((row) => row.runtimeId === runtimeId) : undefined

  return Boolean(
    profile?.ready &&
    profile.primary &&
    profile.kind === 'card' &&
    profile.card === 'anthropic' &&
    !profile.sourceInstanceId &&
    !profile.imported,
  )
}

/** The model the next message goes with: the one picked for it, else the chat's own. */
export function nextModel(
  options: readonly SessionConfigOption[] | undefined,
  queued?: readonly Selection[] | null,
) {
  const model = options?.find((option) => option.kind === 'model')

  return queued?.find((selection) => selection.configId === model?.id)?.value ?? model?.currentValue
}

/** The cutoff in the app's language, in the person's own time zone. */
export function retirementDate(at: string, language: string) {
  return new Intl.DateTimeFormat(language, { dateStyle: 'long', timeStyle: 'short' }).format(
    new Date(at),
  )
}

export function modelRetirement(input: {
  offer: LocalEngine | null | undefined
  runtimeId?: string
  model?: string
  now: string
}) {
  if (!input.model || !isDirectAnthropic(input.offer, input.runtimeId)) return

  return anthropicChatRetirement(input.model, input.now)
}

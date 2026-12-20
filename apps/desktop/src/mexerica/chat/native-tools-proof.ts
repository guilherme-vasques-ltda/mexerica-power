// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Which saved conversations may offer the voluntary native tools proof, and what each answer says.
import { t } from '../../i18n'

import type { SessionConfigState } from '../../api/session-config-types'
import type { NativeToolsStatus } from '../connect-ai/checks'
import type { LocalEngine } from '../engine/contract'

type Profile = LocalEngine['profiles'][number]

const NATIVE_CARDS = new Set<string>(['google', 'xai'])
const STATUSES = new Set<string>(['ok', 'cancelled', 'unsupported', 'route', 'unreached', 'api'])

/**
 * The direct Google or Grok card this conversation runs on: created here, never imported or
 * copied. `confirmed` holds only this person's connections ready on this computer.
 */
export function nativeConnection(confirmed: readonly Profile[], runtimeId: string | undefined) {
  return confirmed.find(
    (profile) =>
      profile.runtimeId === runtimeId &&
      profile.kind === 'card' &&
      profile.primary &&
      !profile.imported &&
      !profile.sourceInstanceId &&
      NATIVE_CARDS.has(profile.card),
  )
}

/** The model chosen in the conversation, when one is. */
export function chosenModel(config: SessionConfigState | null | undefined) {
  const option = config?.options.find((item) => item.kind === 'model')

  return option?.currentValue.trim() || undefined
}

/** An answer this screen does not know reads as the provider's refusal. */
export const proofStatus = (status: unknown): NativeToolsStatus =>
  typeof status === 'string' && STATUSES.has(status) ? (status as NativeToolsStatus) : 'api'

export function proofText(status: NativeToolsStatus, provider: string, model: string): string {
  switch (status) {
    case 'ok':
      return t(
        '{model} called the example tool through {provider}. This only proves the example; it does not change what this conversation can do.',
        { model, provider },
      )
    case 'cancelled':
      return t('Test cancelled.')
    case 'unsupported':
      return t('{model} did not call the example tool through {provider}.', { model, provider })
    case 'route':
      return t('This test is not available for this conversation right now.')
    case 'unreached':
      return t('Could not reach {provider}. Check the internet connection and try again.', {
        provider,
      })
    case 'api':
      return t('{provider} could not run the test. Try again later.', { provider })
  }
}

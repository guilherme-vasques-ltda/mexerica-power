import { t } from '../../i18n/index.ts'
import { askHome, HomeError } from '../home/client.ts'

import { announcesHeldMessages, parseHeldMessages } from './contract.ts'

import type { HeldDecision, HeldMessage } from './contract.ts'

/**
 * Whether this team's server holds messages. An old one (404) says no; any other failure throws, so
 * the last answer stays.
 */
export async function heldMessagesSupported(teamId: string): Promise<boolean> {
  try {
    return announcesHeldMessages(await askHome(teamId, { kind: 'capabilities' }))
  } catch (error) {
    if (error instanceof HomeError && error.status === 404) return false
    throw error
  }
}

export async function readHeldMessages(teamId: string): Promise<HeldMessage[]> {
  return parseHeldMessages(await askHome(teamId, { kind: 'heldMessages' }))
}

export async function decideHeldMessage(
  teamId: string,
  heldId: string,
  decision: HeldDecision,
): Promise<void> {
  await askHome(teamId, { kind: 'decideHeldMessage', heldId, decision })
}

/** Why a decision was refused, in words the person can act on. */
export function decisionFailure(error: unknown): string {
  const status = error instanceof HomeError ? error.status : 0

  if (status === 412) return t('This automation is off. Turn it on, then run the message.')
  if (status === 404 || status === 409) return t('This message was already decided.')

  return t('The message is still held. Try again in a moment.')
}

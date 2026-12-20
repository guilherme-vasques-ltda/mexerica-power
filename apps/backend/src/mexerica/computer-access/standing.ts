// Standing-access checks for device tools (MEP-393): the actor's own standing
// grant, or a one-off approval this conversation's owner gave on the card.
import {
  canUseComputerAccess,
  requireComputerAccessManager,
} from '@/lib/agent/devices/computer-access'
import {
  hasComputerAccessGrant,
  grantComputerAccessInConversation,
} from '@/lib/agent/devices/computer-access-grants'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'

import type { ComputerAccessKind } from '@/lib/agent/devices/computer-access'
import type { LocalRuntimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

export async function defaultStandingAccess(
  ctx: PreviewToolContext,
  deviceId: string,
  kind?: 'screen' | 'apps',
  stopMark?: string,
): Promise<boolean | 'chat' | null> {
  const need: ComputerAccessKind = kind ?? 'apps'
  const device = await requireComputerAccessManager(ctx.userId, ctx.teamId, deviceId).catch(
    () => null,
  )

  if (!device) return null
  if (canUseComputerAccess(device, ctx.userId, ctx.teamId, need)) return true

  const granted = await hasComputerAccessGrant({
    sessionId: ctx.sessionId,
    ownerUserId: ctx.userId,
    deviceId,
    kind: need,
    stopMark,
  }).catch(() => false)

  return granted ? 'chat' : false
}

export async function defaultGrantConversation(
  ctx: PreviewToolContext,
  deviceId: string,
  kind: 'screen' | 'apps',
  stopMark?: string,
): Promise<void> {
  await grantComputerAccessInConversation({
    sessionId: ctx.sessionId,
    ownerUserId: ctx.userId,
    deviceId,
    kind,
    stopMark,
  })
}

/**
 * The cut mark the computer last announced for this kind (MEP-1077). Undefined: the computer runs
 * an app from before cut marks, which keeps the old behavior. Null: the mark cannot be confirmed
 * (no presence, or an app that announces marks but not this one), so nothing may be sent.
 */
export async function defaultStopMark(
  ownerUserId: string,
  deviceId: string,
  kind: ComputerAccessKind,
  store: Pick<LocalRuntimePresenceStore, 'get'> = runtimePresenceStore(),
): Promise<StopMarkRead> {
  const presence = await store.get(ownerUserId, deviceId).catch(() => null)

  if (!presence?.status) return null
  if (presence.status.computerPaused === true) return COMPUTER_PAUSED
  const marks = presence.status.stopMarks

  return marks === undefined ? undefined : (marks[kind] ?? null)
}

/** The person paused computer use on that computer; only that computer resumes it. */
export const COMPUTER_PAUSED = Symbol('computer-paused')

/** A mark, undefined from an older app, null when unconfirmed, or paused. */
export type StopMarkRead = string | undefined | null | typeof COMPUTER_PAUSED

/** What the model reads while the person has paused computer use there. */
export const COMPUTER_PAUSED_TEXT =
  'The person paused computer use on that computer, so nothing ran. Wait for them to resume it there, then ask again.'

/** What the model reads when the cut mark could not be confirmed. */
export const STOP_MARK_UNCONFIRMED =
  'Could not confirm on that computer whether the person stopped computer use, so nothing ran. Try again in a moment.'

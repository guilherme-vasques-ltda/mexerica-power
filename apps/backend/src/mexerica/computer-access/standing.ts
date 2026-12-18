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

/** The cut mark the computer last announced for this kind (MEP-1077); absent from older apps. */
export async function defaultStopMark(
  ownerUserId: string,
  deviceId: string,
  kind: 'screen' | 'apps',
): Promise<string | undefined> {
  const presence = await runtimePresenceStore().get(ownerUserId, deviceId)

  return presence?.status?.stopMarks?.[kind]
}

// Standing-access checks for device tools (MEP-393): the actor's own standing
// grant, or a one-off approval this conversation's owner gave on the card.
import {
  canUseComputerAccess,
  requireComputerAccessManager,
} from '@/lib/agent/devices/computer-access'
import { hasComputerAccessGrant } from '@/lib/agent/devices/computer-access-grants'
import { grantComputerAccessInConversation } from '@/lib/agent/devices/computer-access-grants'

import type { ComputerAccessKind } from '@/lib/agent/devices/computer-access'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

export async function defaultStandingAccess(
  ctx: PreviewToolContext,
  deviceId: string,
  kind?: 'screen' | 'apps',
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
  }).catch(() => false)

  return granted ? 'chat' : false
}

export async function defaultGrantConversation(
  ctx: PreviewToolContext,
  deviceId: string,
  kind: 'screen' | 'apps',
): Promise<void> {
  await grantComputerAccessInConversation({
    sessionId: ctx.sessionId,
    ownerUserId: ctx.userId,
    deviceId,
    kind,
  })
}

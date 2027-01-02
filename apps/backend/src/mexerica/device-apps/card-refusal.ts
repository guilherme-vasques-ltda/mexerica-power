// The question before a change, a removal or the location, and what must still hold after the yes.
import { dateWarnings } from '../calendar/date-checks'

import { removedItem } from './cards'
import { decideAccess } from './policy'

import type { DeviceAppHost } from './devices'
import type { DeviceAppGrantStore } from './grants'
import type { LiveTurn } from './live-turn'
import type { OperationKind } from './policy'
import type { DeviceAppToolDeps } from './tools'
import type { DeviceAppOffer } from './types'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

/**
 * Asks the person in a card. Why nothing was changed, or null once they approved and the turn, the
 * device, the team and the grant all still hold.
 */
export async function cardRefusal(
  ctx: PreviewToolContext,
  deps: Pick<DeviceAppToolDeps, 'asked' | 'approve' | 'hosts' | 'liveTurn' | 'member' | 'grants'>,
  call: {
    offer: DeviceAppOffer
    operation: string
    kind: OperationKind
    host: DeviceAppHost
    key: Parameters<DeviceAppGrantStore['access']>[0]
    args: Record<string, unknown>
    turn: LiveTurn
  },
): Promise<string | null> {
  const { offer, operation, kind, host, key, args, turn } = call
  const item = removedItem(operation, args)

  if (item === null)
    return 'To delete, pass expected.title as you read it, at most 120 characters, so the person sees what goes. Nothing was changed.'
  const warnings =
    kind === 'change'
      ? dateWarnings({
          start: args.start ?? args.due,
          end: args.end,
          allDay: args.allDay,
          now: new Date(),
          asked: await deps.asked(turn).catch(() => ''),
        })
      : []
  const card = {
    app: offer.app,
    operation,
    device: host.label,
    ...(item ? { item } : {}),
    ...(warnings.length > 0 ? { dateWarnings: warnings } : {}),
  }

  if (!(await deps.approve(ctx, { deviceId: host.deviceId }, card)))
    return 'The person did not approve this. Nothing was changed.'
  // The card took a while: the turn, the device, the team or the grant may be gone by now.
  const still = (await deps.hosts(ctx.userId)).some((h) => h.deviceId === host.deviceId)

  if (!still || !(await deps.liveTurn(ctx)) || !(await deps.member(ctx)))
    return 'This turn or this device is no longer valid. Nothing was changed.'
  if (decideAccess(kind, await deps.grants.access(key)).decision === 'deny')
    return 'The grant was taken away meanwhile. Nothing was changed.'

  return null
}

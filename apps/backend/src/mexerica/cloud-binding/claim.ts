// The linked machine asks for its place in the team, signed with the key it enrolled with. It gets
// the one-time join token of the order's own device, which the existing join redeems.

import { deleteDeviceJoinTokens, issueDeviceJoinToken } from '@/lib/agent/devices/join-tokens'
import { getAgentDevice, revokeAgentDeviceCredential } from '@/lib/agent/devices/store'
import { AppError } from '@/lib/errors'

import { verifyMachineRequest } from '../cloud-agent/signal'
import { agentMachines } from '../cloud-agent/store'
import { eligibleMachines } from '../cloud-stock/machines'
import { stockMachines, stockOrders } from '../cloud-stock/store'

import { stockDenial } from './gate'
import { liveSessions } from './sessions'

import type { SignedSignal } from '../cloud-agent/signal'
import type { SessionDeps } from './sessions'

export const BINDING_DOMAIN = 'mexerica-machine-binding:v1\n'
export const BINDING_TOKEN_TTL_SEC = 5 * 60

const notReady = () =>
  new AppError(409, 'binding_unavailable', 'There is no computer to join for this machine now')

/**
 * One device per order, however often this is asked: a repeat drops the earlier token and
 * credential. A computer that is already connected gets nothing more.
 */
export async function claimBinding(
  signed: SignedSignal,
  now = new Date(),
  sessions: SessionDeps = liveSessions(),
): Promise<{ token: string; expiresAt: Date }> {
  const { machine, sentAt } = await verifyMachineRequest(signed, BINDING_DOMAIN, now)
  const fresh = await agentMachines().updateOne(
    {
      _id: machine._id,
      publicKey: signed.publicKey,
      $or: [{ lastClaimAt: { $exists: false } }, { lastClaimAt: { $lt: sentAt } }],
    },
    { $set: { lastClaimAt: sentAt } },
  )

  if (!fresh.matchedCount) throw new AppError(409, 'replayed', 'This request was already received')
  const order = await stockOrders().findOne({
    machineId: machine._id,
    generation: machine.generation,
    status: 'linked',
  })
  const healthy =
    order &&
    (await stockMachines().findOne({
      ...eligibleMachines(now),
      _id: machine._id,
      orderId: order._id,
      generation: order.generation,
    }))
  const device = order?.deviceId ? await getAgentDevice(order.userId, order.deviceId) : null

  if (!healthy || !device || (await stockDenial(device))) throw notReady()
  if (await sessions.presence.get(device.userId, device.deviceId))
    throw new AppError(409, 'already_bound', 'This computer is already connected')
  await deleteDeviceJoinTokens(device.deviceId)
  await revokeAgentDeviceCredential(device.userId, device.deviceId)

  return issueDeviceJoinToken(device.userId, {
    deviceId: device.deviceId,
    stock: true,
    expiresInSec: BINDING_TOKEN_TTL_SEC,
  })
}

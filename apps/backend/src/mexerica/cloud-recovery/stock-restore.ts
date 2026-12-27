import { currentBinding, fenceState, provenDestination } from '../cloud-binding/current'
import { confirmIsolation, rotateIdentity, startRelocation } from '../cloud-binding/relocation'
import { teamOrder } from '../cloud-stock/orders'

import { RecoveryError, sameBinding } from './ports'
import { restoreTeam } from './restore'

import type { Binding, RecoveryPorts } from './ports'
import type { RestoreInput } from './restore'

type StockRestorePorts = Omit<
  RecoveryPorts,
  'currentBinding' | 'fence' | 'provenDestination' | 'rotateIdentity'
> & {
  destinationMounted: RecoveryPorts['provenDestination']
  verifyIsolation: Parameters<typeof confirmIsolation>[3]
  now?: () => Date
}

export function restoreStockTeam(
  input: RestoreInput,
  operator: Parameters<typeof startRelocation>[0],
  evidence: Parameters<typeof confirmIsolation>[2] | undefined,
  ports: StockRestorePorts,
) {
  const { teamId, target, restoreId, destination } = input
  const now = ports.now ?? (() => new Date())
  const findRelocation = async (from: Binding) => {
    const order = await teamOrder(teamId)

    if (order?.status !== 'linked') throw new RecoveryError('stale_generation')
    const completed = order.previous?.restoreId === restoreId && sameBinding(order, target)

    if (!completed && !sameBinding(order, from)) throw new RecoveryError('stale_generation')

    return { teamId, orderId: order._id, target, restoreId }
  }
  let relocation: Awaited<ReturnType<typeof findRelocation>>

  return restoreTeam(
    input,
    {
      ...ports,
      currentBinding,
      fence: fenceState,
      provenDestination: async (team, install, folder) =>
        (await ports.destinationMounted(team, install, folder)) &&
        (await provenDestination(team, install, now())),
      rotateIdentity: async () => rotateIdentity(operator, relocation, now()),
    },
    async ({ from }) => {
      if (!(await ports.destinationMounted(teamId, target, destination)))
        throw new RecoveryError('destination_unproven')
      relocation = await findRelocation(from)
      await startRelocation(operator, relocation, now())
      if (evidence && (await fenceState(teamId, from)) !== 'stopped')
        await confirmIsolation(operator, relocation, evidence, ports.verifyIsolation, now())
    },
  )
}

// What the team's cloud machines keep, for the registry (MEP-1412). A deleted team or account ends
// each machine first, so nothing keeps running that no one can reach; one the provider has not
// confirmed gone throws, which holds the receipt until a later pass ends it.
import { endCloudMachine, cloudMachineLifecycleDeps } from '../box-drivers/lifecycle'
import { CLOUD_MACHINES, cloudMachines } from '../box-drivers/machines'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './types'
import type { CloudMachine } from '../box-drivers/machines'

async function endAll(machines: CloudMachine[]) {
  const deps = cloudMachineLifecycleDeps()

  for (const machine of machines) await endCloudMachine(deps, machine)
}

export const CLOUD_MACHINES_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: CLOUD_MACHINES,
    holds:
      'Which machine at which provider each of the team’s cloud computers is, and when it expires',
    exported: false,
    why: 'A machine runs at a provider on this server’s or the team’s account',
    eraseTeam: async (teamId) =>
      endAll(
        await cloudMachines()
          .find({ teamId: sameTeam(teamId) })
          .toArray(),
      ),
    eraseAccount: async (userId) => endAll(await cloudMachines().find({ userId }).toArray()),
  },
]

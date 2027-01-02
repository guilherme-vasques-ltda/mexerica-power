// What the team's cloud machines keep, for the registry (MEP-1412). A deleted team or account ends
// each machine first, so nothing keeps running that no one can reach. One that fails does not stop
// the others; any failure throws at the end, which holds the receipt until a later pass ends it.
import { cloudMachineLifecycleDeps, endCloudMachines } from '../box-drivers/lifecycle'
import { CLOUD_MACHINES, cloudMachines } from '../box-drivers/machines'

import { eraseTeamCloudDevices } from '../cloud-work/device'
import { CLOUD_KEPT, dropKept } from '../cloud-work/kept'
import { CLOUD_WORK_SPANS, cloudWorkSpans } from '../cloud-work/spans'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './types'
import type { CloudMachine } from '../box-drivers/machines'

async function endAll(machines: CloudMachine[]) {
  const failures = await endCloudMachines(cloudMachineLifecycleDeps(), machines)

  if (failures.length) throw new AggregateError(failures, 'A cloud machine has not ended yet')
}

export const CLOUD_MACHINES_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: CLOUD_MACHINES,
    holds:
      'Which machine at which provider each of the team’s cloud computers is, and when it expires',
    exported: false,
    why: 'A machine runs at a provider on this server’s or the team’s account',
    eraseTeam: async (teamId) => {
      await endAll(
        await cloudMachines()
          .find({ teamId: sameTeam(teamId) })
          .toArray(),
      )
      await eraseTeamCloudDevices(teamId)
    },
    eraseAccount: async (userId) => endAll(await cloudMachines().find({ userId }).toArray()),
  },
  {
    collection: CLOUD_KEPT,
    holds: 'Where the files of each delivered piece of cloud work are kept, with size and hash',
    exported: false,
    why: 'The files themselves are downloaded from the work that made them',
    eraseTeam: (teamId) => dropKept({ teamId }),
    eraseAccount: (userId) => dropKept({ userId }),
  },
  // After the machines, whose end closes what they still count.
  {
    collection: CLOUD_WORK_SPANS,
    holds: 'When each of the team’s cloud computers was on, for its monthly hours',
    exported: false,
    why: 'It counts use of this server’s own provider account',
    eraseTeam: (teamId) => cloudWorkSpans().deleteMany({ teamId, to: { $exists: true } }),
    // The team used those hours, so they still count, without saying who did.
    eraseAccount: (userId) => cloudWorkSpans().updateMany({ userId }, { $set: { userId: '' } }),
  },
]

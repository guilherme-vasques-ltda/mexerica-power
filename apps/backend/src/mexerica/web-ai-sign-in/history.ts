// Whether a computer has had an AI a person connected. It is kept on the computer's record, so
// removing that AI does not make the next one a first connection again.
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { agentDevices } from '@/lib/agent/devices/store'

import type { LocalRuntimeStatus } from '@/lib/agent/devices/local-runtime/protocol'
import type { AgentDevice } from '@/lib/agent/devices/store'

type Computer = { userId: string; deviceId: string }
type Cli = NonNullable<LocalRuntimeStatus['instances']>[number]['cli']
type Records = Pick<AgentDevice, 'signIns' | 'aiConnectedAt' | 'box'>

export type HistoryDeps = {
  device: (ref: Computer) => Promise<Records | null>
  status: (ref: Computer) => Promise<LocalRuntimeStatus | undefined>
}

const historyDeps: HistoryDeps = {
  device: ({ userId, deviceId }) =>
    agentDevices().findOne(
      { userId, deviceId },
      { projection: { signIns: 1, aiConnectedAt: 1, 'box.provider': 1 } },
    ),
  status: async ({ userId, deviceId }) =>
    (await runtimePresenceStore().get(userId, deviceId))?.status,
}

/** A computer that cannot say counts as having one. */
export async function hasHadAi(ref: Computer, deps = historyDeps): Promise<boolean> {
  const [device, status] = await Promise.all([deps.device(ref), deps.status(ref)])

  if (!device || !status || device.aiConnectedAt || device.signIns?.length) return true
  // On a bought computer, OpenCode is signed in on its free models alone.
  const free = (provider: string) => provider === 'opencode' && device.box?.provider === 'stock'
  // A person's own computer may hold an account from its terminal, which nothing here records. An
  // AI still being connected is the one exception: it cannot say yet.
  const unclear = ({ installed, loggedIn, probeError }: Cli) =>
    !device.box && (Boolean(probeError) || (installed && loggedIn === null))

  return (
    Object.entries(status.agents).some(
      ([name, agent]) => agent && !free(name) && (agent.cli.loggedIn || unclear(agent.cli)),
    ) ||
    Boolean(
      status.instances?.some(
        ({ provider, state, cli }) =>
          !free(provider) && (cli.loggedIn || (state !== 'pending' && unclear(cli))),
      ),
    )
  )
}

/** Kept before an AI is removed, whatever connected it. */
export async function keepAiHistory(ref: Computer): Promise<void> {
  if (!(await hasHadAi(ref))) return
  await agentDevices().updateOne(
    { userId: ref.userId, deviceId: ref.deviceId, aiConnectedAt: { $exists: false } },
    { $set: { aiConnectedAt: new Date() } },
  )
}

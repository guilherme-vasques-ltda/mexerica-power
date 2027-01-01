// What only a computer about to be deleted has: what its agents never sent to GitHub, as counts.
// It never wakes the computer, and the caller has already authorized its deletion.
import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { readLocalFile } from '@/lib/claude-code-preview/runtime-file'
import {
  presenceStatus,
  unknown,
  unsentAnswer,
  UNSENT_TIMEOUT_MS,
} from '@/mexerica/conversation-move/unsent'

import type { UnsentDeps, UnsentState } from '@/mexerica/conversation-move/unsent'

const QUESTION = JSON.stringify({ action: 'unsentInAgent' })

export async function unsentOnComputer(
  { userId, deviceId }: { userId: string; deviceId: string },
  teamId: string,
  actorId: string,
  deps: UnsentDeps = {},
): Promise<UnsentState> {
  try {
    const status = await (deps.status ?? presenceStatus)(userId, deviceId)

    if (!status) return unknown('offline')
    if (!status.unsentInAgentCheck || !status.instances) return unknown('unsupported')
    const ask =
      deps.ask ??
      ((runtimeId, input) => readLocalFile(teamId, actorId, runtimeId, input, UNSENT_TIMEOUT_MS))
    const answers = await Promise.all(
      status.instances.map(async ({ provider, instanceId }) =>
        unsentAnswer(
          await ask(localRuntimeId({ userId, deviceId, provider, instanceId }), QUESTION),
        ),
      ),
    )
    const total = { files: 0, commits: 0, noRemote: false }

    for (const answer of answers) {
      // One agent that did not answer may hold the only copy of something.
      if (answer.state === 'unknown') return answer
      if (answer.state === 'clean') continue
      total.files += answer.files
      total.commits += answer.commits
      total.noRemote ||= answer.noRemote
    }

    return total.files || total.commits || total.noRemote
      ? { state: 'changed', ...total }
      : { state: 'clean' }
  } catch {
    return unknown('failed')
  }
}

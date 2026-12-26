// Whether a computer a team left may go back to the stock. The computer's own word proves
// nothing: the reinstall has to be confirmed from outside, and its folders found empty.
import { readdir } from 'node:fs/promises'

import { RecoveryError, sameBinding } from './ports'

import type { Binding, RecoveryPorts } from './ports'

export type ReentryPorts = Pick<RecoveryPorts, 'currentBinding' | 'fence'> & {
  /** What the operator or the provider confirms; null without that confirmation. */
  reinstallOf: (machineId: string) => Promise<{ generation: number } | null>
}

/** Only reads. Erasing is the provider's reinstall, never this code. */
export async function proveReentry(
  input: { previousTeamId: string; previous: Binding; folders: string[] },
  ports: ReentryPorts,
): Promise<Binding> {
  const { previousTeamId, previous, folders } = input
  const refuse = () => new RecoveryError('not_clean')

  if (sameBinding(await ports.currentBinding(previousTeamId), previous)) throw refuse()
  if ((await ports.fence(previousTeamId, previous)) !== 'stopped')
    throw new RecoveryError('old_generation_running')
  const reinstall = await ports.reinstallOf(previous.machineId)

  if (!reinstall || reinstall.generation <= previous.generation || !folders.length) throw refuse()
  for (const folder of folders) {
    const found = await readdir(folder).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return []
      throw error
    })

    if (found.length) throw refuse()
  }

  return { machineId: previous.machineId, generation: reinstall.generation }
}

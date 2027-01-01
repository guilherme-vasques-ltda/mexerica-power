// What a move leaves unsent to GitHub on the computer a conversation works on. Only counts come
// back, never names, paths or contents. The caller has already authorized the destination.
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { readLocalFile } from '@/lib/claude-code-preview/runtime-file'

import { sameComputer } from './destination'

import type { LocalRuntimeStatus } from '@/lib/agent/devices/local-runtime/protocol'
import type { AgentConversation } from '@/lib/agent/db'

export type UnsentState =
  | { state: 'clean' }
  | { state: 'changed'; files: number; commits: number; noRemote: boolean }
  | { state: 'unknown'; reason: 'offline' | 'unsupported' | 'failed' }

export type UnsentDeps = {
  status?: (userId: string, deviceId: string) => Promise<LocalRuntimeStatus | null | undefined>
  ask?: (runtimeId: string, input: string) => Promise<string>
}

type Moving = Pick<AgentConversation, 'workspace' | 'teamId' | 'runtimeId' | 'mexericaProjectId'>

/** Longer than the computer's own limit, so its answer arrives first. */
export const UNSENT_TIMEOUT_MS = 8_000

export const unknown = (reason: 'offline' | 'unsupported' | 'failed'): UnsentState => ({
  state: 'unknown',
  reason,
})

export const presenceStatus = async (userId: string, deviceId: string) => {
  const presence = await runtimePresenceStore().get(userId, deviceId)

  return presence ? (presence.status ?? ({} as LocalRuntimeStatus)) : null
}

const isCount = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) >= 0

export function unsentAnswer(answer: string): UnsentState {
  const { unsent } = JSON.parse(answer) as { unsent?: Record<string, unknown> }
  const { files, commits, noRemote } = unsent ?? {}

  if (!isCount(files) || !isCount(commits) || typeof noRemote !== 'boolean')
    return unknown('failed')

  return files || commits || noRemote
    ? { state: 'changed', files, commits, noRemote }
    : { state: 'clean' }
}

/** Undefined where there is no project folder to leave behind, or it stays on the same computer. */
export async function unsentChanges(
  conversation: Moving,
  targetId: string,
  actorId: string,
  deps: UnsentDeps = {},
): Promise<UnsentState | undefined> {
  const { workspace, teamId, mexericaProjectId } = conversation

  if (workspace?.kind !== 'folder' && !mexericaProjectId) return undefined
  const sourceId = workspace?.runtimeId ?? conversation.runtimeId

  if (sourceId && sameComputer(sourceId, targetId)) return undefined
  if (!workspace || !teamId) return unknown('failed')
  const from = parseLocalRuntimeId(workspace.runtimeId)

  if (!from) return unknown('unsupported')
  try {
    const status = await (deps.status ?? presenceStatus)(from.userId, from.deviceId)

    if (!status) return unknown('offline')
    if (!status.unsentCheck) return unknown('unsupported')
    const input = JSON.stringify({ action: 'unsentChanges', path: workspace.path })
    const answer = await (deps.ask
      ? deps.ask(workspace.runtimeId, input)
      : readLocalFile(teamId, actorId, workspace.runtimeId, input, UNSENT_TIMEOUT_MS))

    return unsentAnswer(answer)
  } catch {
    return unknown('failed')
  }
}

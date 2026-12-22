// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A chat opens one memory's detail in Memories. Only the id travels: the server decides what is shown.
import { requestSettingsSection } from '../settings-link/openSettings'

import { memoryTabTarget } from './settings-route'

import type { AgentMemoryScope } from '../../api'

type Opening = { id: string; scope: AgentMemoryScope }

let waiting: Opening | undefined

/** Opens Memories in the scope the memory belongs to, on its detail. */
export function openMemory({ id, scope }: Opening) {
  waiting = { id, scope }
  requestSettingsSection(memoryTabTarget(scope))
}

/** The memory a chat asked to open, handed over once and only to its own scope. */
export function takeMemoryOpening(scope: AgentMemoryScope) {
  const opening = waiting

  waiting = undefined

  return opening?.scope === scope ? opening.id : undefined
}

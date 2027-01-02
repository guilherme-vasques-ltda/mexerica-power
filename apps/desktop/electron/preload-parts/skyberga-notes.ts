// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The notes a person writes for apps, for Settings. What goes and what comes is checked here too.
import { NOTES_IPC, isNotesCommand, isNotesReply } from '../../shared/mexerica/skyberga-notes.ts'

import type { SkybergaNotesBridge } from '../../shared/mexerica/skyberga-notes.ts'

type Invoke = { invoke: (channel: string, ...args: unknown[]) => Promise<unknown> }

export const createNotesBridge =
  (ipc: Invoke): SkybergaNotesBridge =>
  async (command) => {
    if (!isNotesCommand(command)) return null
    const reply = await ipc.invoke(NOTES_IPC, command).catch(() => null)

    return isNotesReply(reply) ? reply : null
  }

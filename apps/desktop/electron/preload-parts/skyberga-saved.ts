// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Saved requests for the bar and Settings. What goes and what comes is checked here too.
import { isSavedCommand, isSavedReply } from '../../shared/mexerica/skyberga-saved/messages.ts'
import {
  SAVED_IPC,
  SAVED_STATE_IPC,
  isSavedState,
} from '../../shared/mexerica/skyberga-saved/types.ts'

import type {
  SavedCommand,
  SavedReply,
  SavedState,
} from '../../shared/mexerica/skyberga-saved/types.ts'

type Invoke = { invoke: (channel: string, ...args: unknown[]) => Promise<unknown> }
type Listen = <T>(
  check: (value: unknown) => value is T,
  listener: (value: T) => void,
  channel: string,
) => () => void

export const createSavedBridge = (ipc: Invoke, listen: Listen) => ({
  /** Null when main did not answer. */
  async command(command: SavedCommand): Promise<SavedReply | null> {
    if (!isSavedCommand(command)) return null
    const reply = await ipc.invoke(SAVED_IPC, command).catch(() => null)

    return isSavedReply(reply) ? reply : null
  },
  onState: (listener: (state: SavedState) => void) =>
    listen(isSavedState, listener, SAVED_STATE_IPC),
})

export type SkybergaSavedBridge = ReturnType<typeof createSavedBridge>

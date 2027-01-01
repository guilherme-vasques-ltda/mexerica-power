// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Saved requests for the bar and Settings. Both ways are checked.
import {
  SAVED_IPC,
  SAVED_STATE_IPC,
  isSavedCommand,
  isSavedReply,
  isSavedState,
} from '../../shared/mexerica/skyberga-saved/types.ts'

import type { SavedCommand, SavedState } from '../../shared/mexerica/skyberga-saved/types.ts'

type Invoke = { invoke: (channel: string, ...args: unknown[]) => Promise<unknown> }
type Listen = <T>(
  check: (v: unknown) => v is T,
  listener: (v: T) => void,
  channel: string,
) => () => void

export const createSavedBridge = (ipc: Invoke, listen: Listen) => ({
  /** Null when main did not answer or the command is not one. */
  async command(command: SavedCommand) {
    if (!isSavedCommand(command)) return null
    const reply = await ipc.invoke(SAVED_IPC, command).catch(() => null)

    return isSavedReply(reply) ? reply : null
  },
  onState: (listener: (state: SavedState) => void) =>
    listen(isSavedState, listener, SAVED_STATE_IPC),
})

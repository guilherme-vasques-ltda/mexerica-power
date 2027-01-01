// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Saved requests for the bar and Settings. What goes and what comes is checked here too.
import { isSavedCommand, isSavedReply } from '../../shared/mexerica/skyberga-saved/messages.ts'
import {
  SAVED_IPC,
  SAVED_STATE_IPC,
  isSavedState,
} from '../../shared/mexerica/skyberga-saved/types.ts'

import type { SkybergaSavedBridge } from '../../shared/mexerica/skyberga-saved/messages.ts'

type Invoke = { invoke: (channel: string, ...args: unknown[]) => Promise<unknown> }
type Listen = <T>(
  check: (value: unknown) => value is T,
  listener: (value: T) => void,
  channel: string,
) => () => void

export const createSavedBridge = (ipc: Invoke, listen: Listen): SkybergaSavedBridge => ({
  async command(command) {
    if (!isSavedCommand(command)) return null
    const reply = await ipc.invoke(SAVED_IPC, command).catch(() => null)

    return isSavedReply(reply) ? reply : null
  },
  onState: (listener) => listen(isSavedState, listener, SAVED_STATE_IPC),
})

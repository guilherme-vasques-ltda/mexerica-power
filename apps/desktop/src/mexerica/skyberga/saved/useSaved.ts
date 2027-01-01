// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback, useEffect, useState } from 'react'

import type { SkybergaSavedBridge } from '../../../../shared/mexerica/skyberga-saved/messages.ts'
import type {
  SavedCommand,
  SavedReply,
  SavedState,
} from '../../../../shared/mexerica/skyberga-saved/types.ts'

export type SendSaved = (command: SavedCommand) => Promise<SavedReply | null>

/** The saved requests as main has them, and the way to change them. */
export function useSaved(bridge: SkybergaSavedBridge | undefined) {
  const [state, setState] = useState<SavedState | null>(null)

  useEffect(() => {
    if (!bridge) return
    let told = false
    const off = bridge.onState((next) => {
      told = true
      setState(next)
    })

    void bridge.command({ type: 'state' }).then((reply) => {
      if (!told && reply?.ok) setState(reply.state)
    })

    return () => {
      told = true
      off()
    }
  }, [bridge])

  const send = useCallback<SendSaved>(
    async (command) => {
      const reply = (await bridge?.command(command)) ?? null

      if (reply?.ok) setState(reply.state)

      return reply
    },
    [bridge],
  )

  return { state, send }
}

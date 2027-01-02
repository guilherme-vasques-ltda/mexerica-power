// MEP-997: a new chat on a machine above its RAM limit waits instead of starting a session there.
// The person may wait (the message goes out by itself once RAM is back under the limit) or pick
// another machine. Nothing already running is touched.
import { useEffect, useState } from 'react'

import { MemoryHoldNotice } from './MemoryHold'
import { blockedReason } from './presentation'

import type { MachineMemory } from './presentation'

export function useMemoryHold({
  memory,
  active,
  submit,
  chooseOther,
}: {
  memory: MachineMemory | null
  /** Only a message that would start a new session waits. */
  active: boolean
  submit: () => void
  chooseOther?: () => void
}) {
  const [waitingOn, setWaitingOn] = useState<string | null>(null)
  const [sends, setSends] = useState(0)
  const blocked = active && memory?.blocked === true
  const waiting = waitingOn !== null && waitingOn === memory?.deviceId

  // Memory came back under the limit while waiting: stop waiting and send, once.
  if (waiting && !blocked) {
    setWaitingOn(null)
    setSends(sends + 1)
  }
  useEffect(() => {
    if (sends > 0) submit()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new release sends
  }, [sends])

  return {
    reason: blocked && memory ? blockedReason(memory) : null,
    notice:
      blocked && memory ? (
        <MemoryHoldNotice
          memory={memory}
          waiting={waiting}
          onWait={() => setWaitingOn(memory.deviceId)}
          onCancel={() => setWaitingOn(null)}
          onChooseOther={chooseOther}
        />
      ) : null,
  }
}

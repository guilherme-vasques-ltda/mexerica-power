// MEP-997 + MEP-1209: combines machine RAM polling, new-chat memory hold, and open-chat pressure handoff.
import { useMachineMemory } from './useMachineMemory'
import { useMemoryHold } from './useMemoryHold'
import { usePressureHandoff } from './PressureHandoffBanner'

import type { RuntimeControl } from '../../components/agent/panel/RuntimeSelector'

export function useMachineNotices({
  runtimeControl,
  newChat,
  readOnly,
  hasUnsyncedLocalFiles,
  submit,
  chooseOther,
}: {
  runtimeControl: RuntimeControl | undefined
  newChat: boolean
  readOnly: boolean
  hasUnsyncedLocalFiles: boolean
  submit: () => void
  chooseOther?: () => void
}) {
  const machine = useMachineMemory(runtimeControl)
  const memoryHold = useMemoryHold({
    memory: machine.memory,
    active: newChat && !readOnly,
    submit,
    chooseOther,
  })
  const pressureHandoff = usePressureHandoff({
    active: !newChat && !readOnly && Boolean(runtimeControl?.sessionId),
    sessionId: runtimeControl?.sessionId,
    device: machine.device,
    devices: machine.devices,
    runtimeControl,
    hasUnsyncedLocalFiles,
  })

  return { machine, memoryHold, pressureHandoff }
}

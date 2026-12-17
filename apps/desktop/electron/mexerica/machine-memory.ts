// MEP-997: setting a machine's RAM limit for new sessions, asked of main, which holds the sign-in.
import { parseMemoryLimit } from '../../src/mexerica/machine-memory/limit.ts'
import { callJson } from '../agent/http.ts'

import type { MemoryLimit } from '../../src/mexerica/machine-memory/limit.ts'

export async function setMachineMemoryLimit(
  deviceId: string,
  teamId: string,
  limit: MemoryLimit,
): Promise<MemoryLimit> {
  const next = parseMemoryLimit(limit)

  if (!next) throw new Error('Invalid memory limit')
  const saved = parseMemoryLimit(
    await callJson<unknown>(
      'PUT',
      `/teams/${encodeURIComponent(teamId)}/computers/${encodeURIComponent(deviceId)}/memory-limit`,
      next,
    ),
  )

  if (!saved) throw new Error('The computer returned an invalid answer')

  return saved
}

export const machineMemoryChannels = {
  'agent:mexericaSetMemoryLimit': (
    _e: unknown,
    ...args: Parameters<typeof setMachineMemoryLimit>
  ) => setMachineMemoryLimit(...args),
}

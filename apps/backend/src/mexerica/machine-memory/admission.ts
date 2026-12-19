// MEP-997: a machine above its RAM limit starts no new session: no new chat, task, Bot or
// subagent there. What already runs on it goes on. The refusal is the runtime's own "not now"
// (409 runtime_not_accepting_message), so the session queue retries it and older clients keep
// their usual handling; `details.reason` lets a newer client say why.
import { readBoxMetrics } from '@/lib/agent/devices/box-metrics'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import { MACHINE_MEMORY_FULL } from './limit'

type Read = (userId: string, deviceId: string) => ReturnType<typeof readBoxMetrics>

const defaultRead: Read = (userId, deviceId) => readBoxMetrics(userId, deviceId)

export type MachineMemoryState = { percent: number | null; limit: number | null; blocked: boolean }

/** This runtime's machine RAM against its limit, or null when there is no machine reading. */
export async function machineMemoryState(
  runtimeId: string | undefined,
  read: Read = defaultRead,
): Promise<MachineMemoryState | null> {
  const machine = runtimeId ? parseLocalRuntimeId(runtimeId) : undefined

  if (!machine) return null
  const reading = await read(machine.userId, machine.deviceId).catch(() => null)

  if (!reading?.metrics) return null
  const percent = reading.memoryPercent ?? null
  const limit = reading.memoryLimit?.enabled ? reading.memoryLimit.percent : null

  return {
    percent: percent === null ? null : Math.round(percent),
    limit,
    blocked: Boolean(reading.memoryBlocked && reading.memoryLimit),
  }
}

/** The refusal for a new session on this runtime's machine, or null when it may start. */
export async function machineMemoryRefusal(
  runtimeId: string | undefined,
  read: Read = defaultRead,
): Promise<AppError | null> {
  const machine = runtimeId ? parseLocalRuntimeId(runtimeId) : undefined

  if (!machine) return null
  const reading = await read(machine.userId, machine.deviceId).catch(() => null)

  if (!runtimeId || !reading?.memoryBlocked || !reading.memoryLimit) return null
  const percent = Math.round(reading.memoryPercent ?? 100)
  const limit = reading.memoryLimit.percent

  logEvent('warn', 'agent.machine_memory.refused', {
    runtime_id: runtimeId,
    percent,
    limit,
  })

  return new AppError(
    409,
    'runtime_not_accepting_message',
    `This machine is using ${String(percent)}% of its memory, above its ${String(limit)}% limit, so it starts nothing new. What already runs goes on. Wait for memory to free up, or pick another machine.`,
    { reason: MACHINE_MEMORY_FULL, percent, limit, runtimeId },
  )
}

export async function assertMachineMemoryRoom(
  runtimeId: string | undefined,
  read?: Read,
): Promise<void> {
  const refusal = await machineMemoryRefusal(runtimeId, read)

  if (refusal) throw refusal
}

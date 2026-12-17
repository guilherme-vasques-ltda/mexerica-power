// MEP-997: how the chat footer shows a machine's RAM: its share, its colour and what uses it.
import { t } from '../../i18n/index.ts'
import { PROGRAM_NAMES } from '../ai-for-bots/model.ts'

import {
  DEFAULT_MEMORY_LIMIT,
  MEMORY_WARN_PERCENT,
  memoryPercent,
  parseMemoryLimit,
} from '../../../shared/mexerica/machine-memory.ts'

import type { AgentDevice } from '../../api/device-types.ts'
import type { MemoryLimit } from '../../../shared/mexerica/machine-memory.ts'

export type RamTone = 'neutral' | 'warn' | 'danger'

/** Neutral below 75%, yellow from there up to the limit, red above it. */
export function ramTone(percent: number, limit: MemoryLimit = DEFAULT_MEMORY_LIMIT): RamTone {
  if (percent > limit.percent) return 'danger'
  if (percent >= MEMORY_WARN_PERCENT) return 'warn'

  return 'neutral'
}

export const RAM_TONE_CLASS: Record<RamTone, string> = {
  neutral: 'text-secondary',
  warn: 'text-warning',
  danger: 'text-error',
}

const gb = (bytes: number) => (bytes / 1024 ** 3).toFixed(1).replace(/\.0$/u, '')

export const bytesLabel = (bytes: number) =>
  bytes >= 1024 ** 3
    ? t('{size} GB', { size: gb(bytes) })
    : t('{size} MB', { size: String(Math.round(bytes / 1024 ** 2)) })

/** A Bot runtime by the name its maker gives it; an unknown one by what the machine said. */
export const sessionLabel = (label: string) =>
  (PROGRAM_NAMES as Record<string, string>)[label] ?? label

export type MachineMemory = {
  deviceId: string
  name: string
  /** Rounded share of RAM in use, or null with no current reading. */
  percent: number | null
  used: number | null
  total: number | null
  limit: MemoryLimit
  adjustable: boolean
  /** Only a live reading blocks a new session. */
  blocked: boolean
  live: boolean
  sessions: { label: string; bytes: number }[]
}

/** A machine's RAM as the devices list reports it; the server's view wins over a local guess. */
export function machineMemory(device: AgentDevice | undefined): MachineMemory | null {
  if (!device) return null
  const current = device.metricsStatus === 'live' || device.metricsStatus === 'stale'
  const memory = current ? device.metrics?.memory : undefined
  const raw = memoryPercent(memory)
  const limit = parseMemoryLimit(device.memoryLimit) ?? DEFAULT_MEMORY_LIMIT
  const live = device.metricsStatus === 'live'

  return {
    deviceId: device.deviceId,
    name: device.label,
    percent: raw === null ? null : Math.round(raw),
    used: memory?.used ?? null,
    total: memory?.total ?? null,
    limit,
    adjustable: device.memoryLimitAdjustable === true,
    blocked: device.memoryBlocked ?? (live && limit.enabled && raw !== null && raw > limit.percent),
    live,
    sessions: (current ? device.metrics?.sessions : undefined) ?? [],
  }
}

/** Why a new chat waits: this machine is above its limit. */
export const blockedReason = (memory: Pick<MachineMemory, 'percent' | 'limit'>) =>
  t('RAM at {percent}%, above the {limit}% limit', {
    percent: String(memory.percent ?? 100),
    limit: String(memory.limit.percent),
  })

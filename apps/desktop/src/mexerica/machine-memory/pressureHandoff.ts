// MEP-1209: detect live host pressure (memory, disk, CPU) on an already-open conversation and
// rank healthy alternate runtimes with spare capacity so the user can move explicitly.
import { t } from '../../i18n/index.ts'
import { diskWarning } from '../../views/settings/boxMetricsPresentation.ts'

import {
  DEFAULT_MEMORY_LIMIT,
  MEMORY_WARN_PERCENT,
} from '../../../shared/mexerica/machine-memory.ts'
import { machineMemory, sessionLabel } from './presentation.ts'

import type { AgentDevice } from '../../api/device-types.ts'
import type { RuntimeControl } from '../../components/agent/panel/RuntimeSelector.tsx'
import type { AgentProvider, RuntimeInstance } from '../../types/runtime.ts'

export const CPU_PRESSURE_PERCENT = 90
export const PRESSURE_DISMISS_TTL_MS = 15 * 60 * 1000

export type PressureReason = 'memory' | 'disk' | 'cpu'

export type HostPressureState = {
  deviceId: string
  deviceName: string
  reasons: PressureReason[]
  memoryBlocked: boolean
  memoryPercent: number | null
  memoryLimitPercent: number
  diskPercent: number | null
  cpuPercent: number | null
  heaviestSession: { label: string; bytes: number } | null
}

export type HandoffTarget = {
  runtimeId: string
  label: string
  provider: AgentProvider
  deviceId: string | null
  deviceLabel: string | null
  memoryPercent: number | null
  access?: AgentDevice['access']
}

export type PressureHandoffPlan = {
  pressure: HostPressureState
  deviceName: string
  bestTarget: HandoffTarget | null
  targets: HandoffTarget[]
  requiresLocalConfirmation: boolean
}

export type RankHandoffInput = {
  currentRuntimeId: string | undefined
  currentDeviceId: string | undefined
  currentProvider: AgentProvider | undefined
  options: RuntimeInstance[]
  devices: AgentDevice[]
}

export type BuildPressurePlanInput = {
  active: boolean
  device: AgentDevice | undefined
  devices: AgentDevice[]
  runtimeControl: RuntimeControl | undefined
  hasUnsyncedLocalFiles?: boolean
}

/** Key used to remember a dismissed banner for one conversation on one host. */
export const pressureDismissKey = (sessionId: string | undefined, deviceId: string): string =>
  `${sessionId ?? 'none'}:${deviceId}`

/** Reads live pressure signals only; stale and offline readings never trigger a handoff prompt. */
export function detectHostPressure(device: AgentDevice | undefined): HostPressureState | null {
  if (!device || device.metricsStatus !== 'live') return null

  const memory = machineMemory(device)
  const disk = diskWarning(device)
  const rawCpu = device.metrics?.cpuPercent
  const cpuPercent =
    typeof rawCpu === 'number' && Number.isFinite(rawCpu) ? Math.round(rawCpu) : null

  const reasons: PressureReason[] = []

  if (memory?.blocked) reasons.push('memory')
  if (disk) reasons.push('disk')
  if (cpuPercent !== null && cpuPercent >= CPU_PRESSURE_PERCENT) reasons.push('cpu')

  if (reasons.length === 0) return null

  const heaviest = memory?.sessions[0]

  return {
    deviceId: device.deviceId,
    deviceName: device.label,
    reasons,
    memoryBlocked: memory?.blocked === true,
    memoryPercent: memory?.percent ?? null,
    memoryLimitPercent: memory?.limit.percent ?? DEFAULT_MEMORY_LIMIT.percent,
    diskPercent: disk?.percent ?? null,
    cpuPercent,
    heaviestSession: heaviest
      ? { label: sessionLabel(heaviest.label), bytes: heaviest.bytes }
      : null,
  }
}

/** Ranks active, online, healthy alternate runtimes with real headroom. */
export function rankHandoffTargets({
  currentRuntimeId,
  currentDeviceId,
  currentProvider,
  options,
  devices,
}: RankHandoffInput): HandoffTarget[] {
  const deviceById = new Map(devices.map((candidate) => [candidate.deviceId, candidate]))
  const targets: HandoffTarget[] = []

  for (const option of options) {
    if (option.provider === 'mexerica-engine') continue
    if (option.status !== 'active') continue
    if (option.notReady || option.starting || option.deletion) continue
    if (currentRuntimeId && option.id === currentRuntimeId) continue

    const localDeviceId = option.local?.deviceId

    if (localDeviceId) {
      if (currentDeviceId && localDeviceId === currentDeviceId) continue
      if (option.local?.online === false) continue

      const candidateDevice = deviceById.get(localDeviceId)

      // Require live metrics on local targets so stale or offline hosts are never offered as spare capacity.
      if (!candidateDevice || candidateDevice.online === false) continue
      if (candidateDevice.metricsStatus !== 'live') continue
      if (detectHostPressure(candidateDevice) !== null) continue
      const candidateMemory = machineMemory(candidateDevice)

      if (!candidateMemory || candidateMemory.blocked || candidateMemory.percent === null) continue
      if (candidateMemory.percent >= MEMORY_WARN_PERCENT) continue

      targets.push({
        runtimeId: option.id,
        label: option.label,
        provider: option.provider,
        deviceId: localDeviceId,
        deviceLabel: candidateDevice.label ?? option.local?.deviceLabel ?? null,
        memoryPercent: candidateMemory.percent,
        access: candidateDevice.access,
      })
      continue
    }

    targets.push({
      runtimeId: option.id,
      label: option.label,
      provider: option.provider,
      deviceId: null,
      deviceLabel: null,
      memoryPercent: null,
    })
  }

  return targets.toSorted((a, b) => {
    const aSame = currentProvider !== undefined && a.provider === currentProvider ? 0 : 1
    const bSame = currentProvider !== undefined && b.provider === currentProvider ? 0 : 1

    if (aSame !== bSame) return aSame - bSame

    const aKnown = a.memoryPercent === null ? 1 : 0
    const bKnown = b.memoryPercent === null ? 1 : 0

    if (aKnown !== bKnown) return aKnown - bKnown
    if (a.memoryPercent !== null && b.memoryPercent !== null && a.memoryPercent !== b.memoryPercent)
      return a.memoryPercent - b.memoryPercent

    return a.label.localeCompare(b.label)
  })
}

/** Builds the handoff plan for an open conversation on a pressured host, or null if quiet. */
export function buildPressureHandoffPlan({
  active,
  device,
  devices,
  runtimeControl,
  hasUnsyncedLocalFiles = false,
}: BuildPressurePlanInput): PressureHandoffPlan | null {
  if (!active) return null
  const pressure = detectHostPressure(device)

  if (!pressure) return null

  const canMove = Boolean(runtimeControl?.onSelect && !runtimeControl?.statusOnly)
  const targets = canMove
    ? rankHandoffTargets({
        currentRuntimeId: runtimeControl?.value?.id,
        currentDeviceId: pressure.deviceId,
        currentProvider: runtimeControl?.value?.provider,
        options: runtimeControl?.options ?? [],
        devices,
      })
    : []
  const bestTarget = targets.at(0) ?? null

  return {
    pressure,
    deviceName: pressure.deviceName,
    bestTarget,
    targets,
    requiresLocalConfirmation: bestTarget !== null && hasUnsyncedLocalFiles,
  }
}

/** Short, localized summary of the active pressure metrics. */
export function pressureReasonsText(pressure: HostPressureState): string {
  const parts: string[] = []

  if (pressure.reasons.includes('memory') && pressure.memoryPercent !== null) {
    parts.push(t('RAM {percent}%', { percent: String(pressure.memoryPercent) }))
  }
  if (pressure.reasons.includes('disk') && pressure.diskPercent !== null) {
    parts.push(t('Disk {percent}%', { percent: String(pressure.diskPercent) }))
  }
  if (pressure.reasons.includes('cpu') && pressure.cpuPercent !== null) {
    parts.push(t('CPU {percent}%', { percent: String(pressure.cpuPercent) }))
  }

  return parts.join(' · ')
}

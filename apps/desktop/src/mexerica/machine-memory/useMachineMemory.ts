// MEP-997: the RAM of the machine the chat's Bot runs on, read every 5 seconds while the window
// shows, from the same devices list every other screen reads. Readings are kept for the
// popover's small charts.
import { useEffect, useSyncExternalStore } from 'react'

import { useAgentDevices } from '../../views/settings/useAgentDevices'

import { machineMemory } from './presentation'

import type { AgentDevice, DeviceMetrics } from '../../api/device-types'
import type { RuntimeControl } from '../../components/agent/panel/RuntimeSelector'
import type { MachineMemory } from './presentation'

export const MACHINE_MEMORY_POLL_MS = 5_000
/** Five minutes of readings at one every 5 seconds. */
export const HISTORY_LENGTH = 60

export type MetricHistoryPoint = { at: number; cpu: number; memory: number }

const histories = new Map<string, MetricHistoryPoint[]>()
const listeners = new Set<() => void>()
let revision = 0

/** Adds a reading once; the same sample seen again by another chat is not counted twice. */
export function recordReading(deviceId: string, metrics: DeviceMetrics | null | undefined) {
  if (!metrics?.memory?.total) return
  const at = Date.parse(metrics.sampledAt)
  const history = histories.get(deviceId) ?? []

  if (!Number.isFinite(at) || (history.at(-1)?.at ?? 0) >= at) return
  const point = {
    at,
    cpu: metrics.cpuPercent,
    memory: (metrics.memory.used / metrics.memory.total) * 100,
  }

  histories.set(deviceId, [...history, point].slice(-HISTORY_LENGTH))
  revision += 1
  for (const listener of listeners) listener()
}

export const readingHistory = (deviceId: string): MetricHistoryPoint[] =>
  histories.get(deviceId) ?? []

const subscribe = (listener: () => void) => {
  listeners.add(listener)

  return () => listeners.delete(listener)
}

export function useReadingHistory(deviceId: string | undefined): MetricHistoryPoint[] {
  useSyncExternalStore(subscribe, () => revision)

  return deviceId ? readingHistory(deviceId) : []
}

/** The machine a chat's selected Bot runs on: a computer or a Box, never a team's pod. */
export function selectedDeviceId(control: RuntimeControl | undefined): string | undefined {
  const selected = control?.options?.find((instance) => instance.id === control.value?.id)

  return selected?.local?.deviceId
}

export function useMachineMemory(control: RuntimeControl | undefined): {
  memory: MachineMemory | null
  device: AgentDevice | undefined
  devices: AgentDevice[]
  reload: () => void
} {
  const deviceId = selectedDeviceId(control)
  const teamId = control?.teamId
  const devices = useAgentDevices(() => MACHINE_MEMORY_POLL_MS, `ram:${teamId ?? ''}`, {
    metrics: true,
    enabled: Boolean(teamId && deviceId),
    teamId,
  })
  const currentDevices =
    devices.list?.devices.map((candidate) =>
      devices.error && candidate.metricsStatus === 'live'
        ? { ...candidate, metricsStatus: 'stale' as const, memoryBlocked: false }
        : candidate,
    ) ?? []
  const device = currentDevices.find((candidate) => candidate.deviceId === deviceId)

  const live = device?.metricsStatus === 'live' ? device : undefined

  useEffect(() => {
    if (live) recordReading(live.deviceId, live.metrics)
  }, [live])

  return { memory: machineMemory(device), device, devices: currentDevices, reload: devices.reload }
}

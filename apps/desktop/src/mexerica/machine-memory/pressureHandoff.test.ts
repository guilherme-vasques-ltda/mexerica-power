import assert from 'node:assert/strict'
import test from 'node:test'

import {
  buildPressureHandoffPlan,
  detectHostPressure,
  pressureDismissKey,
  pressureReasonsText,
  rankHandoffTargets,
} from './pressureHandoff.ts'

import type { AgentDevice } from '../../api/device-types.ts'
import type { RuntimeControl } from '../../components/agent/panel/RuntimeSelector.tsx'
import type { RuntimeInstance } from '../../types/runtime.ts'

const GB = 1024 ** 3

const makeDevice = (over: Partial<AgentDevice> = {}): AgentDevice => ({
  deviceId: 'mac-a',
  label: 'Mac A',
  platform: 'darwin',
  online: true,
  metricsStatus: 'live',
  metrics: {
    sampledAt: new Date().toISOString(),
    cpuPercent: 20,
    memory: { used: 8 * GB, total: 16 * GB },
    disk: { used: 40 * GB, total: 100 * GB },
  },
  ...over,
})

const makeLocalRuntime = (
  id: string,
  deviceId: string,
  deviceLabel: string,
  over: Partial<RuntimeInstance> = {},
): RuntimeInstance => ({
  id,
  provider: 'claude-code',
  label: `Claude Code on ${deviceLabel}`,
  status: 'active',
  kind: 'local',
  createdAt: '2026-01-01T00:00:00Z',
  local: {
    ownerUserId: 'u1',
    deviceId,
    deviceLabel,
    online: true,
    signedIn: true,
    ...over.local,
  },
  ...over,
})

test('detectHostPressure ignores healthy, missing, stale, and offline readings', () => {
  assert.equal(detectHostPressure(undefined), null)
  assert.equal(detectHostPressure(makeDevice()), null)
  assert.equal(
    detectHostPressure(
      makeDevice({
        metricsStatus: 'stale',
        metrics: {
          ...makeDevice().metrics!,
          cpuPercent: 99,
          memory: { used: 15.5 * GB, total: 16 * GB },
          disk: { used: 98 * GB, total: 100 * GB },
        },
      }),
    ),
    null,
  )
  assert.equal(
    detectHostPressure(
      makeDevice({
        metricsStatus: 'offline',
        metrics: { ...makeDevice().metrics!, cpuPercent: 99 },
      }),
    ),
    null,
  )
})

test('detectHostPressure detects memory, disk, and CPU pressure with heaviest session', () => {
  const memoryPressured = detectHostPressure(
    makeDevice({
      metrics: {
        ...makeDevice().metrics!,
        memory: { used: 15 * GB, total: 16 * GB },
        sessions: [{ label: 'codex', bytes: 6 * GB }],
      },
    }),
  )

  assert.deepEqual(memoryPressured?.reasons, ['memory'])
  assert.equal(memoryPressured?.memoryBlocked, true)
  assert.equal(memoryPressured?.heaviestSession?.label, 'Codex')
  assert.match(pressureReasonsText(memoryPressured!), /RAM 94%/u)

  const diskAndCpu = detectHostPressure(
    makeDevice({
      metrics: {
        ...makeDevice().metrics!,
        cpuPercent: 92.4,
        disk: { used: 91 * GB, total: 100 * GB },
      },
    }),
  )

  assert.deepEqual(diskAndCpu?.reasons, ['disk', 'cpu'])
  assert.equal(diskAndCpu?.memoryBlocked, false)
  assert.equal(diskAndCpu?.diskPercent, 91)
  assert.equal(diskAndCpu?.cpuPercent, 92)
  assert.match(pressureReasonsText(diskAndCpu!), /Disk 91%.*CPU 92%/u)
})

test('rankHandoffTargets excludes unhealthy, same-host, offline, disabled, and engine runtimes', () => {
  const healthyMac = makeDevice({
    deviceId: 'mac-b',
    label: 'Mac B',
    access: 'owner',
    metrics: {
      ...makeDevice().metrics!,
      memory: { used: 6 * GB, total: 16 * GB },
    },
  })
  const busyMac = makeDevice({
    deviceId: 'mac-c',
    label: 'Mac C',
    metrics: {
      ...makeDevice().metrics!,
      memory: { used: 12 * GB, total: 16 * GB }, // 75% >= warn threshold
    },
  })
  const hotCpuMac = makeDevice({
    deviceId: 'mac-d',
    label: 'Mac D',
    metrics: {
      ...makeDevice().metrics!,
      cpuPercent: 95,
      memory: { used: 4 * GB, total: 16 * GB },
    },
  })
  const offlineMac = makeDevice({ deviceId: 'mac-e', label: 'Mac E', online: false })
  const staleMac = makeDevice({ deviceId: 'mac-g', label: 'Mac G', metricsStatus: 'stale' })
  const spareCodex = makeDevice({
    deviceId: 'mac-f',
    label: 'Mac F',
    metrics: {
      ...makeDevice().metrics!,
      memory: { used: 3 * GB, total: 16 * GB },
    },
  })

  const ranked = rankHandoffTargets({
    currentRuntimeId: 'rt-a',
    currentDeviceId: 'mac-a',
    currentProvider: 'claude-code',
    devices: [makeDevice(), healthyMac, busyMac, hotCpuMac, offlineMac, staleMac, spareCodex],
    options: [
      makeLocalRuntime('rt-a', 'mac-a', 'Mac A'),
      makeLocalRuntime('rt-a-2', 'mac-a', 'Mac A'),
      makeLocalRuntime('rt-b', 'mac-b', 'Mac B'),
      makeLocalRuntime('rt-c', 'mac-c', 'Mac C'),
      makeLocalRuntime('rt-d', 'mac-d', 'Mac D'),
      makeLocalRuntime('rt-e', 'mac-e', 'Mac E'),
      makeLocalRuntime('rt-g', 'mac-g', 'Mac G'),
      makeLocalRuntime('rt-unknown', 'mac-missing', 'Mac Missing'),
      makeLocalRuntime('rt-f', 'mac-f', 'Mac F', { provider: 'codex' }),
      makeLocalRuntime('rt-off', 'mac-b', 'Mac B', {
        local: {
          ownerUserId: 'u1',
          deviceId: 'mac-b',
          deviceLabel: 'Mac B',
          online: false,
          signedIn: true,
        },
      }),
      makeLocalRuntime('rt-disabled', 'mac-b', 'Mac B', { status: 'disabled' }),
      makeLocalRuntime('rt-engine', 'mac-b', 'Mac B', { provider: 'mexerica-engine' }),
    ],
  })

  // Same provider first (Mac B / claude-code), then codex (Mac F) even though Mac F has lower RAM.
  assert.deepEqual(
    ranked.map((item) => item.runtimeId),
    ['rt-b', 'rt-f'],
  )
  assert.equal(ranked[0]?.memoryPercent, 38)
  assert.equal(ranked[0]?.access, 'owner')
})

test('buildPressureHandoffPlan respects active, statusOnly, onSelect, and local confirmation', () => {
  const pressured = makeDevice({
    metrics: { ...makeDevice().metrics!, memory: { used: 15 * GB, total: 16 * GB } },
  })
  const healthy = makeDevice({
    deviceId: 'mac-b',
    label: 'Mac B',
    metrics: { ...makeDevice().metrics!, memory: { used: 4 * GB, total: 16 * GB } },
  })
  const control = {
    value: { id: 'rt-a', provider: 'claude-code', label: 'Claude Code on Mac A' },
    options: [
      makeLocalRuntime('rt-a', 'mac-a', 'Mac A'),
      makeLocalRuntime('rt-b', 'mac-b', 'Mac B'),
    ],
    onSelect: () => {},
  } as RuntimeControl

  assert.equal(
    buildPressureHandoffPlan({
      active: false,
      device: pressured,
      devices: [pressured, healthy],
      runtimeControl: control,
    }),
    null,
  )

  const readOnlyPlan = buildPressureHandoffPlan({
    active: true,
    device: pressured,
    devices: [pressured, healthy],
    runtimeControl: { ...control, statusOnly: true },
  })

  assert.equal(readOnlyPlan?.bestTarget, null)

  const safePlan = buildPressureHandoffPlan({
    active: true,
    device: pressured,
    devices: [pressured, healthy],
    runtimeControl: control,
    hasUnsyncedLocalFiles: false,
  })

  assert.equal(safePlan?.bestTarget?.runtimeId, 'rt-b')
  assert.equal(safePlan?.requiresLocalConfirmation, false)

  const localRiskPlan = buildPressureHandoffPlan({
    active: true,
    device: pressured,
    devices: [pressured, healthy],
    runtimeControl: control,
    hasUnsyncedLocalFiles: true,
  })

  assert.equal(localRiskPlan?.requiresLocalConfirmation, true)
  assert.equal(pressureDismissKey('sess-1', 'mac-a'), 'sess-1:mac-a')
  assert.equal(pressureDismissKey(undefined, 'mac-a'), 'none:mac-a')
})

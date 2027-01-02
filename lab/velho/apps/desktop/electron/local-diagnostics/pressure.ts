import type { ThermalState } from '../../shared/types/local-diagnostics-types.ts'
import type { SystemProcess } from './process-system.ts'

export const SAMPLE_MS = 5_000
const WINDOWS_SAMPLE_MS = 15_000

export const cpuSampleInterval = (platform: NodeJS.Platform) =>
  platform === 'win32' ? WINDOWS_SAMPLE_MS : SAMPLE_MS
const CPU_HIGH = 85
const CPU_LOW = 60
const HIGH_DURATION_MS = 20_000
const LOW_DURATION_MS = 15_000
const CPU_REMINDER_MS = 300_000
const THERMAL_REMINDER_MS = 120_000

type CpuState = {
  highFor: number
  lowFor: number
  notice: number | null
  at: number
}

export function stepCpu(
  previous: CpuState | undefined,
  cpu: number,
  now: number,
  maxSampleGap = SAMPLE_MS * 2,
): CpuState {
  const elapsed = previous ? now - previous.at : 0
  const valid = elapsed > 0 && elapsed <= maxSampleGap
  const highFor = cpu >= CPU_HIGH ? (valid ? (previous?.highFor ?? 0) + elapsed : 0) : 0
  const lowFor = cpu < CPU_LOW ? (valid ? (previous?.lowFor ?? 0) + elapsed : 0) : 0
  let notice = previous?.notice ?? null

  if (!valid || lowFor >= LOW_DURATION_MS) notice = null
  if (highFor >= HIGH_DURATION_MS && (notice === null || now - notice >= CPU_REMINDER_MS))
    notice = now

  return { highFor, lowFor, notice, at: now }
}

type CpuGroup = { cpu: number; target: SystemProcess; notice: number }
type OwnedSample = { rootId: string; process: SystemProcess }

export class CpuPressure {
  private readonly maxSampleGap: number
  private previous = new Map<number, OwnedSample>()
  private states = new Map<string, CpuState>()
  private last: number | undefined

  constructor(sampleInterval = SAMPLE_MS) {
    this.maxSampleGap = sampleInterval * 2
  }

  reset() {
    this.previous.clear()
    this.states.clear()
    this.last = undefined
  }

  sample(owned: OwnedSample[], now: number): Map<string, CpuGroup> {
    const elapsed = this.last === undefined ? 0 : now - this.last
    const totals = new Map<string, { cpu: number; hottest: number; target: SystemProcess }>()

    if (elapsed <= 0 || elapsed > this.maxSampleGap) this.reset()
    for (const item of owned) {
      const current = item.process
      const prior = this.previous.get(current.pid)

      if (prior?.rootId !== item.rootId || prior.process.birth !== current.birth) continue
      const delta = current.cpuMs - prior.process.cpuMs

      if (!Number.isFinite(delta) || delta < 0) continue
      const cpu = (100 * delta) / elapsed
      const total = totals.get(item.rootId)

      totals.set(item.rootId, {
        cpu: (total?.cpu ?? 0) + cpu,
        hottest: Math.max(total?.hottest ?? 0, cpu),
        target: total && total.hottest >= cpu ? total.target : current,
      })
    }
    this.last = now
    this.previous = new Map(owned.map((item) => [item.process.pid, item]))
    const next = new Map<string, CpuState>()
    const notices = new Map<string, CpuGroup>()

    for (const [id, { cpu, target }] of totals) {
      const state = stepCpu(this.states.get(id), cpu, now, this.maxSampleGap)

      next.set(id, state)
      if (state.notice !== null) notices.set(id, { cpu, target, notice: state.notice })
    }
    this.states = next

    return notices
  }
}

export function normalizeThermal(value: unknown): ThermalState {
  switch (value) {
    case 'nominal':
    case 'fair':
    case 'serious':
    case 'critical':
      return value
    default:
      return 'unknown'
  }
}

export function stepThermal(
  previous: { thermal: ThermalState; thermalNotice: number | null },
  thermal: ThermalState,
  now: number,
) {
  let thermalNotice = previous.thermalNotice

  if (thermal !== 'serious' && thermal !== 'critical') thermalNotice = null
  else if (
    thermalNotice === null ||
    (previous.thermal !== 'critical' && thermal === 'critical') ||
    now - thermalNotice >= THERMAL_REMINDER_MS
  )
    thermalNotice = now

  return { thermal, thermalNotice }
}

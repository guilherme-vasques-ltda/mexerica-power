import type { ResourceUsage } from '../../../../shared/mexerica/resource-monitor.ts'

type Reading = { elapsed: number; cpu: number; memory: number }
type Request = { resourceUsage: number }

const missing: ResourceUsage = { cpu: null, memory: null }
const positive = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0

export class WorkerMeter {
  private sequence = 0
  private previous?: Reading
  private pending?: {
    id: number
    result: Promise<ResourceUsage>
    settle: (usage: ResourceUsage) => void
  }

  private readonly request: (value: Request) => void

  constructor(request: (value: Request) => void) {
    this.request = request
  }

  sample() {
    if (this.pending) return this.pending.result
    const id = ++this.sequence
    let finish!: (usage: ResourceUsage) => void
    const result = new Promise<ResourceUsage>((resolve) => {
      finish = resolve
    })
    const timer = setTimeout(() => this.close(), 1_000)
    const settle = (usage: ResourceUsage) => {
      clearTimeout(timer)
      this.pending = undefined
      finish(usage)
    }

    this.pending = { id, result, settle }
    try {
      this.request({ resourceUsage: id })
    } catch {
      settle(missing)
    }

    return result
  }

  receive(id: unknown, elapsed: unknown, cpu: unknown, memory: unknown) {
    if (!this.pending || this.pending.id !== id) return
    if (!positive(elapsed) || !positive(cpu) || !positive(memory)) {
      this.close()

      return
    }
    const previous = this.previous
    const duration = previous ? elapsed - previous.elapsed : 0
    const work = previous ? cpu - previous.cpu : 0

    this.previous = { elapsed, cpu, memory }
    this.pending.settle({
      cpu: duration > 0 && work >= 0 ? Math.round((work / duration) * 100) : null,
      memory,
    })
  }

  close() {
    this.pending?.settle(missing)
  }
}

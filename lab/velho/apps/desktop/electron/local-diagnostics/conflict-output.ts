import { AddressInUseDetector, RecentConflicts } from './address-in-use.ts'

import type { AddressConflict } from '../../shared/types/local-diagnostics-types.ts'
import type { ConflictEndpoint } from './address-in-use.ts'
import type { PageOwner } from './process-registry.ts'

export function watchConflictOutput(
  notify: (conflict: ConflictEndpoint) => void,
  now: () => number,
) {
  const streams = { stdout: new AddressInUseDetector(), stderr: new AddressInUseDetector() }
  const recent = new RecentConflicts()
  const publish = (conflict: ConflictEndpoint) => {
    if (recent.accept(conflict.port, now())) notify(conflict)
  }
  const flush = () => {
    clearTimeout(timer)
    timer = undefined
    for (const detector of Object.values(streams)) {
      const conflict = detector.flush()

      if (conflict) publish(conflict)
    }
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  let closed = false

  return {
    output(chunk: string, stream: keyof typeof streams = 'stdout') {
      if (closed) return
      for (const conflict of streams[stream].push(chunk)) publish(conflict)
      clearTimeout(timer)
      timer = setTimeout(flush, 250)
      timer.unref()
    },
    dispose() {
      if (closed) return
      closed = true
      flush()
    },
  }
}

const CONFLICT_TTL_MS = 60_000

type ActiveConflict = { notice: AddressConflict; timer: ReturnType<typeof setTimeout> }

export class ConflictNotices {
  private readonly notices = new Map<PageOwner | undefined, ActiveConflict>()

  show(owner: PageOwner | undefined, notice: AddressConflict, expire: () => void) {
    this.delete(owner)
    const timer = setTimeout(() => {
      this.delete(owner)
      expire()
    }, CONFLICT_TTL_MS).unref()

    this.notices.set(owner, { notice, timer })
  }

  get(owner: PageOwner) {
    const personal = this.notices.get(owner)?.notice
    const global = this.notices.get(undefined)?.notice

    return personal && (!global || personal.detectedAt >= global.detectedAt) ? personal : global
  }

  delete(owner: PageOwner | undefined) {
    clearTimeout(this.notices.get(owner)?.timer)
    this.notices.delete(owner)
  }

  clear() {
    for (const owner of this.notices.keys()) this.delete(owner)
  }
}

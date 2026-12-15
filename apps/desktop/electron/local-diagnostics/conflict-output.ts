import { AddressInUseDetector, RecentConflicts } from './address-in-use.ts'

import type { ConflictEndpoint } from './address-in-use.ts'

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

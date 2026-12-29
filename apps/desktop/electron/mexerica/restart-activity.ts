const blockers = new Set<() => boolean>()
let pending = 0
let revision = 0

export function restartActivityRevision() {
  return revision
}

export function noteRestartActivity() {
  revision += 1
}

export function watchRestartActivity(blocked: () => boolean) {
  blockers.add(blocked)
  noteRestartActivity()

  return () => {
    blockers.delete(blocked)
    noteRestartActivity()
  }
}

export function holdRestart() {
  pending += 1
  noteRestartActivity()
  let held = true

  return () => {
    if (!held) return
    held = false
    pending -= 1
    noteRestartActivity()
  }
}

export async function duringRestartActivity<T>(run: () => Promise<T>): Promise<T> {
  const release = holdRestart()

  try {
    return await run()
  } finally {
    release()
  }
}

export function trackRestartOperation<Args extends unknown[], T>(
  run: (...args: Args) => Promise<T>,
) {
  return (...args: Args) => duringRestartActivity(() => run(...args))
}

export function restartActivityBlocked() {
  return pending > 0 || [...blockers].some((blocked) => blocked())
}

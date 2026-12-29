export type IdleRestartGate = {
  stillIdle: () => boolean
  verify: () => Promise<boolean>
}

export function restartGate(deps: {
  quiet: () => boolean
  revision: () => number
  check: () => Promise<boolean>
}): IdleRestartGate {
  const revision = deps.revision()
  const stillIdle = () => {
    try {
      return deps.quiet() && revision === deps.revision()
    } catch {
      return false
    }
  }

  return {
    stillIdle,
    async verify() {
      if (!stillIdle()) return false
      try {
        return (await deps.check()) && stillIdle()
      } catch {
        return false
      }
    },
  }
}

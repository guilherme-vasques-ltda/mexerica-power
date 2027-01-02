export type EngineCapabilities = {
  mexericaEngine?: unknown
  mexericaEnginePlatforms?: unknown
  mexericaEngineProfileSwitch?: unknown
  mexericaEngineModelList?: unknown
  mexericaEngineCardsOff?: unknown
}

// The first server only routed Mac profiles. Recovery to an external runtime remains available.
export function serverSupportsEngine(
  features: EngineCapabilities | null,
  platform: NodeJS.Platform,
  recover = false,
) {
  if (features?.mexericaEngine !== 1) return false
  if (recover) return true
  const allowed = features.mexericaEnginePlatforms

  if (allowed === undefined) return platform === 'darwin'

  return Array.isArray(allowed) && allowed.includes(platform)
}

export function supportedLibc(version: unknown) {
  if (typeof version !== 'string' || !/^\d+\.\d+(?:\.\d+)?$/u.test(version)) return false
  const [major = 0, minor = 0] = version.split('.').map(Number)

  return major > 2 || (major === 2 && minor >= 36)
}

export function linuxEngineIssue() {
  if (process.platform !== 'linux') return
  try {
    const report = process.report?.getReport() as
      { header?: { glibcVersionRuntime?: string } } | undefined

    if (supportedLibc(report?.header?.glibcVersionRuntime)) return
  } catch {
    // An unavailable system report must not prevent the rest of the app from starting.
  }

  return 'unsupported-linux' as const
}

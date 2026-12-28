type Capabilities = { agentCapabilities?: { _meta?: Record<string, unknown> } } | null

/** One entry of the metadata a runtime reports in its `initialize` answer. */
export function runtimeCapability(initializeResult: unknown, name: string): unknown {
  return (initializeResult as Capabilities)?.agentCapabilities?._meta?.[name]
}

/** Build identity from `initialize`. Unstamped runtimes omit these keys. */
export function runtimeBuildInfo(initializeResult: unknown): {
  buildSha?: string
  adapterVersion?: string
} {
  const buildSha = runtimeCapability(initializeResult, 'dev.openab/buildSha')
  const adapterVersion = runtimeCapability(initializeResult, 'dev.openab/adapterVersion')

  return {
    ...(typeof buildSha === 'string' && buildSha ? { buildSha } : {}),
    ...(typeof adapterVersion === 'string' && adapterVersion ? { adapterVersion } : {}),
  }
}

export function runtimeJobs(initializeResult: unknown): string[] {
  const jobs = runtimeCapability(initializeResult, 'dev.openab/runtimeJobs')

  return Array.isArray(jobs) ? jobs.filter((job): job is string => typeof job === 'string') : []
}

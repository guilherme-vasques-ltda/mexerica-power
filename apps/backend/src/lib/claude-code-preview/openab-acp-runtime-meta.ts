/** Build identity from `initialize`. Unstamped runtimes omit these keys. */
export function runtimeBuildInfo(initializeResult: unknown): {
  buildSha?: string
  adapterVersion?: string
} {
  if (!initializeResult || typeof initializeResult !== 'object') return {}
  const capabilities = (initializeResult as Record<string, unknown>).agentCapabilities

  if (!capabilities || typeof capabilities !== 'object') return {}
  const meta = (capabilities as Record<string, unknown>)._meta

  if (!meta || typeof meta !== 'object') return {}
  const record = meta as Record<string, unknown>
  const buildSha = record['dev.openab/buildSha']
  const adapterVersion = record['dev.openab/adapterVersion']

  return {
    ...(typeof buildSha === 'string' && buildSha ? { buildSha } : {}),
    ...(typeof adapterVersion === 'string' && adapterVersion ? { adapterVersion } : {}),
  }
}

export function runtimeJobs(initializeResult: unknown): string[] {
  if (!initializeResult || typeof initializeResult !== 'object') return []
  const capabilities = (initializeResult as Record<string, unknown>).agentCapabilities

  if (!capabilities || typeof capabilities !== 'object') return []
  const meta = (capabilities as Record<string, unknown>)._meta

  if (!meta || typeof meta !== 'object') return []
  const jobs = (meta as Record<string, unknown>)['dev.openab/runtimeJobs']

  return Array.isArray(jobs) ? jobs.filter((job): job is string => typeof job === 'string') : []
}

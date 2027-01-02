// Which engine Skyberga acts through on this computer, and the concrete reason when it cannot
// (MEP-1078). Main reads it; the settings page and the preload only check and show it.

/** The oldest bundled Cua Driver this app expects. */
export const ENGINE_MIN_VERSION = '0.76.0'

export type EnginePermission = 'screen' | 'accessibility'

export type EngineStatus =
  | { state: 'ready'; version: string }
  | { state: 'permission'; version: string; missing: EnginePermission[] }
  | { state: 'outdated'; version: string; required: string }
  | { state: 'missing'; looked: 'app' | 'developer' }
  | { state: 'not_starting' }
  | { state: 'unsupported' }

const VERSION = /(\d+)\.(\d+)\.(\d+)/

/** The x.y.z a `--version` line names, or null when it names none. */
export function engineVersion(output: string): string | null {
  const found = VERSION.exec(output)

  return found ? `${found[1]}.${found[2]}.${found[3]}` : null
}

/** Whether version `a` is older than `b`, both x.y.z. */
export function olderThan(a: string, b: string): boolean {
  const left = a.split('.').map(Number)
  const right = b.split('.').map(Number)

  for (let i = 0; i < 3; i++) if (left[i] !== right[i]) return left[i] < right[i]

  return false
}

const isVersion = (value: unknown): value is string =>
  typeof value === 'string' && /^\d+\.\d+\.\d+$/.test(value)

export function isEngineStatus(value: unknown): value is EngineStatus {
  if (!value || typeof value !== 'object') return false
  const status = value as Record<string, unknown>
  const keys = Object.keys(status).sort().join(',')

  switch (status.state) {
    case 'ready':
      return keys === 'state,version' && isVersion(status.version)
    case 'permission':
      return (
        keys === 'missing,state,version' &&
        isVersion(status.version) &&
        Array.isArray(status.missing) &&
        status.missing.length > 0 &&
        status.missing.every((item) => item === 'screen' || item === 'accessibility')
      )
    case 'outdated':
      return (
        keys === 'required,state,version' && isVersion(status.version) && isVersion(status.required)
      )
    case 'missing':
      return keys === 'looked,state' && (status.looked === 'app' || status.looked === 'developer')
    case 'not_starting':
    case 'unsupported':
      return keys === 'state'
    default:
      return false
  }
}

/** What reading the engine needs from the computer, so the rule stays testable without one. */
export type EngineProbe = {
  platform: string
  /** The bundled driver, or undefined when it is not there. */
  driver: () => string | undefined
  /** Whether a developer runtime folder replaces the app's own. */
  developer: boolean
  /** What `<driver> --version` prints; rejects when it does not start. */
  version: (driver: string) => Promise<string>
  /** Each macOS grant the engine needs, or null where none applies. */
  permissions: () => Record<EnginePermission, boolean> | null
}

/** The engine in use, or the first concrete reason it cannot be used. */
export async function readEngineStatus(probe: EngineProbe): Promise<EngineStatus> {
  if (probe.platform !== 'darwin' && probe.platform !== 'win32') return { state: 'unsupported' }
  const driver = probe.driver()

  if (!driver) return { state: 'missing', looked: probe.developer ? 'developer' : 'app' }
  let version: string | null

  try {
    version = engineVersion(await probe.version(driver))
  } catch {
    return { state: 'not_starting' }
  }
  if (!version) return { state: 'not_starting' }
  if (olderThan(version, ENGINE_MIN_VERSION))
    return { state: 'outdated', version, required: ENGINE_MIN_VERSION }
  const granted = probe.permissions()
  const missing = granted
    ? (['accessibility', 'screen'] as const).filter((grant) => !granted[grant])
    : []

  return missing.length > 0
    ? { state: 'permission', version, missing }
    : { state: 'ready', version }
}

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Keeps the engines found on this computer (OpenCode, Claude Code, Codex, ...) current without anyone
// opening a terminal. The engines stop updating themselves behind the shim, so the Desktop runs each one's
// own update command: at launch, every few hours, and when a failed one is retried. It waits while a task
// runs here, and a running engine keeps the version it started with; the next one picks up the update.
//
// Runtime imports stay free of Electron so this loads under plain `node --test`.

import { LOCAL_AGENT_PROVIDERS } from '../main/local-runtime/providers.ts'

import { classifyEngineUpdateError, toEngineUpdateEntry } from './engine-update-error.ts'

import type {
  EngineUpdateErrorKind,
  EngineUpdateStatus,
  EngineUpdatesState,
} from '../../src/mexerica/engine-updates/contract.ts'
import type { LocalAgentProvider } from '../main/local-runtime/providers.ts'

const external = (name: string) =>
  name !== 'custom' && LOCAL_AGENT_PROVIDERS.some((provider) => provider === name)

export const ENGINE_UPDATE_EVERY_MS = 6 * 60 * 60_000
export const ENGINE_UPDATE_RETRY_MS = 60 * 60_000
/** A relaunch inside this window does not look again. */
export const ENGINE_UPDATE_RELAUNCH_MS = 30 * 60_000

/** 'self' runs the engine's own command, 'reinstall' reinstalls it from npm, 'manual' leaves it alone. */
export type EngineMode = 'self' | 'reinstall' | 'manual'

export type InstalledEngine = { provider: LocalAgentProvider; name: string; mode: EngineMode }

type Remembered = { name: string; version?: string; updatedAt?: string; checkedAt?: string }

export type EnginePersisted = {
  enabled: boolean
  /** The last full check; a relaunch soon after it does not repeat it. */
  lastRunAt?: number
  /** When the app last looked for the engines, by a check or on its own. */
  scannedAt?: number
  engines: Partial<Record<LocalAgentProvider, Remembered & { manual?: true }>>
  /** The names of the programs in use from Homebrew's folders, which the app does not update. */
  homebrew?: string[]
}

export type EngineUpdateDeps = {
  now: () => number
  installed: () => Promise<InstalledEngine[]>
  homebrew?: () => Promise<string[]>
  version: (provider: LocalAgentProvider) => Promise<string | undefined>
  update: (provider: LocalAgentProvider, mode: EngineMode) => Promise<void>
  /** A task or turn runs on this computer now. */
  busy: () => Promise<boolean>
  load: () => unknown
  save: (value: EnginePersisted) => void
  changed: () => void
  fail: (provider: LocalAgentProvider, error: unknown) => void
}

/** For a computer whose owner never chose, the switch is on. */
export function parseEnginePersisted(value: unknown): EnginePersisted {
  const raw = (value ?? {}) as Partial<EnginePersisted>

  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : true,
    ...(typeof raw.lastRunAt === 'number' ? { lastRunAt: raw.lastRunAt } : {}),
    ...(typeof raw.scannedAt === 'number' ? { scannedAt: raw.scannedAt } : {}),
    engines:
      raw.engines && typeof raw.engines === 'object'
        ? Object.fromEntries(Object.entries(raw.engines).filter(([id]) => external(id)))
        : {},
    ...(Array.isArray(raw.homebrew) ? { homebrew: raw.homebrew.map(String) } : {}),
  }
}

export class EngineUpdates {
  private readonly deps: EngineUpdateDeps
  private persisted: EnginePersisted
  private readonly status = new Map<LocalAgentProvider, EngineUpdateStatus>()
  private readonly failures = new Map<LocalAgentProvider, EngineUpdateErrorKind>()
  private readonly forced = new Set<LocalAgentProvider>()
  /** The engines this round still has to update; kept while a task runs, so none is run twice. */
  private queue: Set<LocalAgentProvider> | null = null
  private failedThisRound = false
  /** The round was only a retry, so the schedule of the regular one stays as it was. */
  private retryOnly = false
  private running = false
  private scanning = false
  private nextAt = Number.POSITIVE_INFINITY

  constructor(deps: EngineUpdateDeps) {
    this.deps = deps
    this.persisted = parseEnginePersisted(deps.load())
  }

  /** The app opened: a round is due, unless one ran a moment ago. */
  start(): void {
    this.nextAt = Math.max(
      this.deps.now(),
      (this.persisted.lastRunAt ?? 0) + ENGINE_UPDATE_RELAUNCH_MS,
    )
  }

  state(): EngineUpdatesState {
    const engines = Object.entries(this.persisted.engines).map(([name, entry]) =>
      toEngineUpdateEntry(name, entry, this.status, this.failures),
    )
    const { enabled, scannedAt, homebrew = [] } = this.persisted
    const at = scannedAt ? { scannedAt: new Date(scannedAt).toISOString() } : {}

    return { enabled, checking: this.running, scanning: this.scanning, ...at, engines, homebrew }
  }

  /** Finds the engines and their versions now, updating none, whatever the switch or a task. */
  async scan(): Promise<EngineUpdatesState> {
    if (this.running || this.scanning) return this.state()
    this.scanning = true
    this.deps.changed()
    try {
      this.keep(await this.look())
      this.deps.save(this.persisted)
    } finally {
      this.scanning = false
      this.deps.changed()
    }

    return this.state()
  }

  private async look(): Promise<{ engine: InstalledEngine; version: string | undefined }[]> {
    const installed = (await this.deps.installed()).filter(({ provider }) => external(provider))

    this.persisted = { ...this.persisted, homebrew: (await this.deps.homebrew?.()) ?? [] }

    return Promise.all(
      installed.map(async (engine) => ({ engine, version: await this.read(engine.provider) })),
    )
  }

  /** What was just found; a status kept for an engine no longer here goes with it. */
  private keep(rows: { engine: InstalledEngine; version: string | undefined }[]): void {
    this.persisted = { ...this.persisted, engines: this.remember(rows), scannedAt: this.deps.now() }
    for (const provider of this.status.keys()) {
      if (this.persisted.engines[provider]) continue
      this.status.delete(provider)
      this.failures.delete(provider)
    }
  }

  setEnabled(enabled: boolean): EngineUpdatesState {
    this.persisted = { ...this.persisted, enabled }
    this.deps.save(this.persisted)
    if (enabled && this.nextAt !== Number.POSITIVE_INFINITY)
      this.nextAt = Math.min(this.nextAt, this.deps.now())
    this.deps.changed()

    return this.state()
  }

  /** Asks for another try at the engine given, or at each one that failed; the next tick runs it. */
  retry(provider?: LocalAgentProvider): void {
    if (provider && !external(provider)) return
    if (provider) this.forced.add(provider)
    else for (const [name, status] of this.status) if (status === 'failed') this.forced.add(name)
  }

  /** Called often; acts only when a round is due (or a retry asked) and nothing runs on this computer. */
  async tick(): Promise<void> {
    const due = this.persisted.enabled && this.deps.now() >= this.nextAt

    if (
      this.running ||
      this.scanning ||
      (!due && this.forced.size === 0) ||
      (await this.deps.busy())
    )
      return
    this.running = true
    this.deps.changed()
    try {
      await this.round()
    } finally {
      this.running = false
      this.deps.changed()
    }
  }

  private async read(provider: LocalAgentProvider): Promise<string | undefined> {
    try {
      return await this.deps.version(provider)
    } catch {
      return undefined
    }
  }

  private stamp(): string {
    return new Date(this.deps.now()).toISOString()
  }

  private async round(): Promise<void> {
    const rows = await this.look()
    const queue = this.startQueue(rows.map(({ engine }) => engine))

    this.keep(rows)
    let postponed = false

    for (const { engine, version } of rows) {
      if (!queue.has(engine.provider) || engine.mode === 'manual') continue
      if (await this.deps.busy()) {
        postponed = true
        break
      }
      await this.update(engine, version)
      queue.delete(engine.provider)
    }
    if (!postponed) this.finishRound()
    this.deps.save(this.persisted)
  }

  /** The engines this round updates: all of them when it is due, plus the ones a retry asked for. */
  private startQueue(installed: InstalledEngine[]): Set<LocalAgentProvider> {
    if (!this.queue) {
      const due = this.persisted.enabled && this.deps.now() >= this.nextAt

      this.retryOnly = !due
      this.queue = new Set(
        due
          ? installed.filter((engine) => engine.mode !== 'manual').map((engine) => engine.provider)
          : [],
      )
    }
    for (const provider of this.forced) this.queue.add(provider)
    this.forced.clear()

    return this.queue
  }

  /** What is kept about each engine on this computer, with the versions just read. */
  private remember(
    rows: { engine: InstalledEngine; version: string | undefined }[],
  ): EnginePersisted['engines'] {
    const engines: EnginePersisted['engines'] = {}

    for (const { engine, version } of rows) {
      const before = this.persisted.engines[engine.provider]
      const entry: Remembered & { manual?: true } = {
        name: engine.name,
        ...(version ? { version } : {}),
        ...(before?.updatedAt ? { updatedAt: before.updatedAt } : {}),
        ...(before?.checkedAt ? { checkedAt: before.checkedAt } : {}),
        ...(engine.mode === 'manual' ? { manual: true as const } : {}),
      }

      engines[engine.provider] = entry
      // Changed under us, for example by the person in a terminal.
      if (before?.version && version && before.version !== version) entry.updatedAt = this.stamp()
      if (engine.mode === 'manual' && !this.status.has(engine.provider)) {
        this.status.set(engine.provider, 'manual')
        entry.checkedAt = this.stamp()
      }
    }

    return engines
  }

  private async update(engine: InstalledEngine, version: string | undefined): Promise<void> {
    const entry = this.persisted.engines[engine.provider] as Remembered

    this.status.set(engine.provider, 'updating')
    this.deps.changed()
    try {
      await this.deps.update(engine.provider, engine.mode)
      const after = await this.read(engine.provider)

      if (after) {
        if (version && after !== version) entry.updatedAt = this.stamp()
        entry.version = after
      }
      entry.checkedAt = this.stamp()
      this.status.set(engine.provider, 'current')
      this.failures.delete(engine.provider)
    } catch (error) {
      this.failedThisRound = true
      this.status.set(engine.provider, 'failed')
      this.failures.set(engine.provider, classifyEngineUpdateError(error))
      this.deps.fail(engine.provider, error)
    }
  }

  private finishRound(): void {
    this.queue = null
    if (!this.retryOnly) {
      this.persisted.lastRunAt = this.deps.now()
      this.nextAt =
        this.deps.now() + (this.failedThisRound ? ENGINE_UPDATE_RETRY_MS : ENGINE_UPDATE_EVERY_MS)
    }
    this.failedThisRound = false
  }
}

export type JsonValue =
  boolean | number | string | null | JsonValue[] | { [key: string]: JsonValue }
export type JsonObject = { [key: string]: JsonValue }

export type SettingValue = boolean | number | string

/** Plain equality on top-level fields of a stored value. No operators, no raw query language. */
export type StorageFilter = Record<string, boolean | number | string | null>

export type PluginCollection = {
  get(id: string): Promise<JsonObject | undefined>
  put(id: string, value: JsonObject): Promise<void>
  delete(id: string): Promise<void>
  /** Every read is already narrowed to this team, plugin and instance; `filter` narrows further. */
  find(filter?: StorageFilter, options?: { limit?: number }): Promise<JsonObject[]>
}

export type FetchRequest = {
  url: string
  method?: 'GET' | 'POST'
  headers?: Record<string, string>
  body?: string
}

export type FetchResult = { status: number; headers: Record<string, string>; body: string }

/** The host adds the secret to the request itself; the plugin never holds the value. */
export type SecretRequest = {
  request: FetchRequest
  /** Where the host puts the secret: a request header and how it is written. */
  attach: { header: string; scheme: 'bearer' | 'raw' }
}

export type PluginEvent = { name: string; ref: string }

export type PluginNotification = { kind: string; ref: string }

export type JobSchedule = { id: string; everySeconds: number }

export type LogFields = Record<string, boolean | number>

/** Structured on purpose: an event name and numbers, never free text that could carry a value. */
export type PluginLogger = {
  debug(event: string, fields?: LogFields): void
  info(event: string, fields?: LogFields): void
  warn(event: string, fields?: LogFields): void
  error(event: string, fields?: LogFields): void
}

export type PluginContext = {
  readonly teamId: string
  readonly pluginId: string
  readonly instanceId: string
  settings: {
    get(): Promise<Record<string, SettingValue>>
    update(patch: Record<string, SettingValue>): Promise<void>
  }
  secrets: {
    has(name: string): Promise<boolean>
    use(name: string, use: SecretRequest): Promise<FetchResult>
  }
  storage: { collection(name: string): PluginCollection }
  http: { fetch(request: FetchRequest): Promise<FetchResult> }
  events: {
    publish(event: PluginEvent): Promise<void>
    subscribe(name: string, handler: (event: PluginEvent) => Promise<void>): () => void
  }
  tools: { register(name: string, handler: (input: JsonObject) => Promise<JsonValue>): void }
  notifications: { send(notification: PluginNotification): Promise<void> }
  grants: { check(operation: string, resource: string): Promise<boolean> }
  jobs: { schedule(job: JobSchedule): Promise<void>; cancel(id: string): Promise<void> }
  logger: PluginLogger
  /** Aborts when the instance is switched off or the operation is cancelled. */
  signal: AbortSignal
}

export const DENIAL_REASONS = [
  'not_declared',
  'key_unavailable',
  'secret_missing',
  'quota_exceeded',
  'network_unavailable',
  'not_available',
  'invalid_input',
  'cancelled',
] as const
export type DenialReason = (typeof DENIAL_REASONS)[number]

/** What a plugin sees when the host refuses: a reason from a closed list, no detail. */
export class PluginDenied extends Error {
  constructor(readonly reason: DenialReason) {
    super(reason)
    this.name = 'PluginDenied'
  }
}

import { PluginDenied } from '@mexerica/plugin-sdk'

import {
  defaultDeps,
  FIELD,
  LOG_EVENT,
  ownedInstanceId,
  SECRET_HEADERS,
  SECRETS,
  SETTINGS,
} from './context-model'
import { openSecret, withSecret } from './context-secrets'
import { collectionApi, getValue, putValue, readSettings, settingProblem } from './context-storage'

import type { ActivityEntry } from './activity'
import type { ContextDeps, Namespace } from './context-model'
import type { EncryptedSecret } from '@/lib/byos/secrets'
import type {
  DenialReason,
  FetchRequest,
  FetchResult,
  LogFields,
  PluginContext,
  PluginLogger,
  SecretRequest,
} from '@mexerica/plugin-sdk'
import type { PluginManifest } from '@mexerica/plugin-sdk'

export { QUOTA, defaultDeps } from './context-model'
export { VALUES_COLLECTION } from './context-storage'
export type { ContextDeps, LogSink, Namespace, ValueRow } from './context-model'
export { secretsStatus, writeSecret } from './context-secrets'
export type { SecretsStatus } from './context-secrets'

function logger(deps: ContextDeps, pluginId: string): PluginLogger {
  const at =
    (level: 'debug' | 'info' | 'warn' | 'error') =>
    (event: string, fields: LogFields = {}) => {
      const clean = Object.fromEntries(
        Object.entries(fields).filter(
          ([field, v]) =>
            FIELD.test(field) &&
            (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))),
        ),
      )

      deps.log({
        level,
        pluginId,
        event: LOG_EVENT.test(event) ? event : 'invalid_event',
        fields: clean,
      })
    }

  return { debug: at('debug'), info: at('info'), warn: at('warn'), error: at('error') }
}

export type ContextOptions = {
  manifest: PluginManifest
  teamId: string
  instanceId: string
  /** Set for a personal or Bot instance: its values are kept under, and erased with, this person. */
  ownerUserId?: string
  signal: AbortSignal
  actor?: string
  deps?: Partial<ContextDeps>
}

/** The `ctx` for one operation on one instance. It holds no database handle, key or session. */
export function createContext(options: ContextOptions): PluginContext {
  const { manifest, teamId, instanceId, signal } = options
  const deps = { ...defaultDeps(), ...options.deps }
  const ns: Namespace = {
    teamId,
    pluginId: manifest.id,
    instanceId: ownedInstanceId(instanceId, options.ownerUserId),
  }
  const audit = (
    operation: ActivityEntry['operation'],
    outcome: ActivityEntry['outcome'],
    reason: ActivityEntry['reason'],
  ) =>
    deps.activity.record({
      ...ns,
      instanceId,
      actor: options.actor,
      operation,
      outcome,
      reason,
      revision: 0,
    })
  const live = () => {
    if (signal.aborted) throw new PluginDenied('cancelled')
  }
  const unavailable = (): never => {
    throw new PluginDenied('not_available')
  }
  const denied = async (
    operation: ActivityEntry['operation'],
    reason: DenialReason,
    activityReason: ActivityEntry['reason'],
  ): Promise<never> => {
    await audit(operation, 'denied', activityReason)
    throw new PluginDenied(reason)
  }
  const hostDeclared = (request: FetchRequest) => {
    try {
      const url = new URL(request.url)

      return url.protocol === 'https:' && manifest.http.hosts.includes(url.hostname)
    } catch {
      return false
    }
  }
  const fetchGate = async (request: FetchRequest): Promise<FetchResult> => {
    live()
    if (!hostDeclared(request)) return denied('fetch', 'not_declared', 'not_declared')
    try {
      return await deps.fetch(request)
    } catch {
      return denied('fetch', 'network_unavailable', 'network_unavailable')
    }
  }

  return {
    teamId,
    pluginId: manifest.id,
    instanceId,
    signal,
    logger: logger(deps, manifest.id),
    settings: {
      async get() {
        live()

        return readSettings(ns, manifest)
      },
      async update(patch) {
        live()
        const entries = Object.entries(patch)

        if (!entries.length || entries.some(([key, v]) => settingProblem(manifest, key, v)))
          throw new PluginDenied('invalid_input')
        await putValue(ns, SETTINGS, 'settings', {
          ...(await readSettings(ns, manifest)),
          ...patch,
        })
        await audit('settings', 'ok', 'ok')
      },
    },
    secrets: {
      async has(name) {
        live()
        if (!manifest.secrets.some((s) => s.name === name)) return false

        return !!(await getValue(ns, SECRETS, name))
      },
      async use(name, use: SecretRequest) {
        live()
        if (!manifest.secrets.some((s) => s.name === name))
          return denied('secret_use', 'not_declared', 'not_declared')
        if (!SECRET_HEADERS.some((h) => h === use.attach?.header?.toLowerCase()))
          return denied('secret_use', 'invalid_input', 'invalid_input')
        if (!hostDeclared(use.request)) return denied('secret_use', 'not_declared', 'not_declared')
        if (!deps.sealer.available())
          return denied('secret_use', 'key_unavailable', 'key_unavailable')
        const row = await getValue(ns, SECRETS, name)

        if (!row) return denied('secret_use', 'secret_missing', 'secret_missing')
        let secret: string

        try {
          secret = openSecret(deps, ns, name, row.value as EncryptedSecret)
        } catch {
          return denied('secret_use', 'key_unavailable', 'key_unavailable')
        }

        return fetchGate(withSecret(use, secret))
      },
    },
    storage: { collection: (name) => collectionApi(ns, name) },
    http: { fetch: fetchGate },
    events: { publish: unavailable, subscribe: unavailable },
    tools: { register: unavailable },
    notifications: { send: unavailable },
    grants: { check: async () => false },
    jobs: { schedule: unavailable, cancel: unavailable },
  }
}

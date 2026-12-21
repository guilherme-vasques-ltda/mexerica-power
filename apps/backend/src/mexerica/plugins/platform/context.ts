import { randomUUID } from 'node:crypto'

import { sealers } from '@/lib/byos/secrets'
import { db } from '@/lib/db'

import { PluginDenied } from '@mexerica/plugin-sdk'

import { pluginActivity } from './activity'

import type { ActivityEntry, ActivitySink } from './activity'
import type { EncryptedSecret } from '@/lib/byos/secrets'
import type {
  DenialReason,
  FetchRequest,
  FetchResult,
  JsonObject,
  JsonValue,
  LogFields,
  PluginCollection,
  PluginContext,
  PluginLogger,
  SecretRequest,
  SettingValue,
  StorageFilter,
} from '@mexerica/plugin-sdk'
import type { PluginManifest } from '@mexerica/plugin-sdk'

export const VALUES_COLLECTION = 'mexerica_plugin_values'

export const QUOTA = {
  valueBytes: 16 * 1024,
  documents: 500,
  totalBytes: 512 * 1024,
  findLimit: 100,
  filterKeys: 5,
  secretBytes: 4096,
} as const

const SETTINGS = '$settings'
const SECRETS = '$secrets'
const NAME = /^[a-z][a-z0-9_-]{0,31}$/
const FIELD = /^[A-Za-z_][A-Za-z0-9_]{0,39}$/
const KEY = /^[A-Za-z0-9_.:-]{1,64}$/
const LOG_EVENT = /^[a-z0-9_.-]{1,64}$/

/** The logical namespace every stored value lives in. It is never taken from the plugin. */
export type Namespace = { teamId: string; pluginId: string; instanceId: string }

export type ValueRow = Namespace & {
  _id: string
  collection: string
  key: string
  value: unknown
  bytes: number
  updatedAt: Date
}

type SecretSealer = {
  seal(plain: string): EncryptedSecret
  open(e: EncryptedSecret): string
  available(): boolean
}

export type LogSink = (record: {
  level: 'debug' | 'info' | 'warn' | 'error'
  pluginId: string
  event: string
  fields: LogFields
}) => void

export type ContextDeps = {
  sealer: SecretSealer
  activity: ActivitySink
  log: LogSink
  /** The outbound call itself. Nothing in this slice reaches the network, so the default denies. */
  fetch: (request: FetchRequest) => Promise<FetchResult>
}

const denyFetch = (): Promise<FetchResult> =>
  Promise.reject(new PluginDenied('network_unavailable'))

export const defaultDeps = (): ContextDeps => ({
  sealer: sealers.linear,
  activity: pluginActivity,
  log: () => {},
  fetch: denyFetch,
})

const values = () => db().collection<ValueRow>(VALUES_COLLECTION)
let ready: Promise<unknown> | undefined

function indexes() {
  ready ??= Promise.all([
    values().createIndex(
      { teamId: 1, pluginId: 1, instanceId: 1, collection: 1, key: 1 },
      { unique: true },
    ),
  ]).catch((err: unknown) => {
    ready = undefined
    throw err
  })

  return ready
}

const nsOf = ({ teamId, pluginId, instanceId }: Namespace): Namespace => ({
  teamId,
  pluginId,
  instanceId,
})
const bytesOf = (value: unknown) => Buffer.byteLength(JSON.stringify(value))

function jsonSafe(value: unknown, depth = 0): value is JsonValue {
  if (value === null || ['boolean', 'string'].includes(typeof value)) return true
  if (typeof value === 'number') return Number.isFinite(value)
  if (depth > 6) return false
  if (Array.isArray(value)) return value.length <= 200 && value.every((v) => jsonSafe(v, depth + 1))
  if (typeof value !== 'object') return false

  return Object.entries(value).every(
    ([key, child]) => !key.startsWith('$') && !key.includes('.') && jsonSafe(child, depth + 1),
  )
}

function checkedValue(value: unknown): JsonObject {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !jsonSafe(value))
    throw new PluginDenied('invalid_input')
  if (bytesOf(value) > QUOTA.valueBytes) throw new PluginDenied('quota_exceeded')

  return value as JsonObject
}

async function usage(ns: Namespace) {
  const [total] = await values()
    .aggregate<{ documents: number; bytes: number }>([
      { $match: nsOf(ns) },
      { $group: { _id: null, documents: { $sum: 1 }, bytes: { $sum: '$bytes' } } },
    ])
    .toArray()

  return { documents: total?.documents ?? 0, bytes: total?.bytes ?? 0 }
}

/** Writes one value inside the namespace, enforcing the quota; the filter always names the namespace. */
async function putValue(ns: Namespace, collection: string, key: string, value: unknown) {
  await indexes()
  const bytes = bytesOf(value)
  const where = { ...nsOf(ns), collection, key }
  const current = await values().findOne(where, { projection: { bytes: 1 } })
  const used = await usage(ns)

  if (
    (!current && used.documents + 1 > QUOTA.documents) ||
    used.bytes - (current?.bytes ?? 0) + bytes > QUOTA.totalBytes
  )
    throw new PluginDenied('quota_exceeded')
  const id = randomUUID()
  const result = await values().findOneAndUpdate(
    where,
    { $set: { value, bytes, updatedAt: new Date() }, $setOnInsert: { _id: id } },
    { upsert: true, returnDocument: 'after', projection: { _id: 1 } },
  )

  if (!current && result?._id === id) {
    const after = await usage(ns)

    if (after.documents > QUOTA.documents || after.bytes > QUOTA.totalBytes) {
      await values().deleteOne({ _id: id })
      throw new PluginDenied('quota_exceeded')
    }
  }
}

const getValue = async (ns: Namespace, collection: string, key: string) => {
  await indexes()

  return values().findOne({ ...nsOf(ns), collection, key })
}

function collectionApi(ns: Namespace, name: string): PluginCollection {
  if (!NAME.test(name)) throw new PluginDenied('invalid_input')
  const keyed = (id: string) => {
    if (!KEY.test(id)) throw new PluginDenied('invalid_input')

    return id
  }

  return {
    async get(id) {
      const row = await getValue(ns, name, keyed(id))

      return row ? (row.value as JsonObject) : undefined
    },
    async put(id, value) {
      await putValue(ns, name, keyed(id), checkedValue(value))
    },
    async delete(id) {
      await indexes()
      await values().deleteOne({ ...nsOf(ns), collection: name, key: keyed(id) })
    },
    async find(filter: StorageFilter = {}, options = {}) {
      await indexes()
      const entries = Object.entries(filter)

      if (
        entries.length > QUOTA.filterKeys ||
        entries.some(
          ([field, v]) =>
            !FIELD.test(field) ||
            !(v === null || ['boolean', 'number', 'string'].includes(typeof v)),
        )
      )
        throw new PluginDenied('invalid_input')
      const limit = Math.min(Math.max(1, Math.floor(options.limit ?? 50)), QUOTA.findLimit)
      const rows = await values()
        .find({
          ...nsOf(ns),
          collection: name,
          ...Object.fromEntries(entries.map(([field, v]) => [`value.${field}`, v])),
        })
        .limit(limit)
        .toArray()

      return rows.map((row) => row.value as JsonObject)
    },
  }
}

function settingProblem(manifest: PluginManifest, key: string, value: unknown) {
  const declared = manifest.settings.find((s) => s.key === key)

  if (!declared || typeof value !== declared.type.replace('enum', 'string')) return true
  if (declared.type === 'enum') return !declared.options!.includes(value as string)
  if (declared.type === 'string') return (value as string).length > 280

  return declared.type === 'number' && !Number.isFinite(value)
}

async function readSettings(ns: Namespace, manifest: PluginManifest) {
  const stored = ((await getValue(ns, SETTINGS, 'settings'))?.value ?? {}) as Record<
    string,
    SettingValue
  >
  const result: Record<string, SettingValue> = {}

  for (const declared of manifest.settings) {
    const value = stored[declared.key] ?? declared.default

    if (value !== undefined) result[declared.key] = value
  }

  return result
}

const bound = (ns: Namespace, name: string) => ({ ...nsOf(ns), name })

export type SecretsStatus = 'ok' | 'key_unavailable' | 'secret_missing'

/** What activation checks: the key must work, and every required secret must already be stored. */
export async function secretsStatus(
  ns: Namespace,
  manifest: PluginManifest,
  sealer: Pick<SecretSealer, 'available'> = sealers.linear,
): Promise<SecretsStatus> {
  if (!manifest.secrets.length) return 'ok'
  if (!sealer.available()) return 'key_unavailable'
  for (const secret of manifest.secrets.filter((s) => s.required)) {
    if (!(await getValue(ns, SECRETS, secret.name))) return 'secret_missing'
  }

  return 'ok'
}

/** The only way a secret is stored. It is for the authenticated owner's channel, never the plugin's ctx. */
export async function writeSecret(
  ns: Namespace,
  manifest: PluginManifest,
  name: string,
  value: string,
  deps: Pick<ContextDeps, 'sealer' | 'activity'> = defaultDeps(),
  actor?: string,
) {
  const audit = (outcome: ActivityEntry['outcome'], reason: ActivityEntry['reason']) =>
    deps.activity.record({
      ...nsOf(ns),
      actor,
      operation: 'secret_write',
      outcome,
      reason,
      revision: 0,
    })

  if (!manifest.secrets.some((s) => s.name === name)) {
    await audit('denied', 'not_declared')
    throw new PluginDenied('not_declared')
  }
  if (!deps.sealer.available()) {
    await audit('denied', 'key_unavailable')
    throw new PluginDenied('key_unavailable')
  }
  if (!value || Buffer.byteLength(value) > QUOTA.secretBytes)
    throw new PluginDenied('invalid_input')
  await putValue(ns, SECRETS, name, deps.sealer.seal(JSON.stringify({ ...bound(ns, name), value })))
  await audit('ok', 'ok')
}

function openSecret(deps: ContextDeps, ns: Namespace, name: string, envelope: EncryptedSecret) {
  const data = JSON.parse(deps.sealer.open(envelope)) as Namespace & { name: string; value: string }

  if (
    data.teamId !== ns.teamId ||
    data.pluginId !== ns.pluginId ||
    data.instanceId !== ns.instanceId ||
    data.name !== name ||
    typeof data.value !== 'string'
  )
    throw new PluginDenied('secret_missing')

  return data.value
}

function withSecret({ request, attach }: SecretRequest, secret: string): FetchRequest {
  return {
    ...request,
    headers: {
      ...request.headers,
      [attach.header]: attach.scheme === 'bearer' ? `Bearer ${secret}` : secret,
    },
  }
}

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
  signal: AbortSignal
  actor?: string
  deps?: Partial<ContextDeps>
}

/** The `ctx` for one operation on one instance. It holds no database handle, key or session. */
export function createContext(options: ContextOptions): PluginContext {
  const { manifest, teamId, instanceId, signal } = options
  const deps = { ...defaultDeps(), ...options.deps }
  const ns: Namespace = { teamId, pluginId: manifest.id, instanceId }
  const audit = (
    operation: ActivityEntry['operation'],
    outcome: ActivityEntry['outcome'],
    reason: ActivityEntry['reason'],
  ) =>
    deps.activity.record({ ...ns, actor: options.actor, operation, outcome, reason, revision: 0 })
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
  const fetchGate = async (request: FetchRequest): Promise<FetchResult> => {
    live()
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

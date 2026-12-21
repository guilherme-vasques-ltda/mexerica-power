import { randomUUID } from 'node:crypto'

import { db } from '@/lib/db'
import { PluginDenied } from '@mexerica/plugin-sdk'

import { FIELD, KEY, NAME, QUOTA, SETTINGS, VALUES_COLLECTION, nsOf } from './context-model'

import type { Namespace, ValueRow } from './context-model'
import type {
  JsonObject,
  JsonValue,
  PluginCollection,
  PluginManifest,
  SettingValue,
  StorageFilter,
} from '@mexerica/plugin-sdk'

const values = () => db().collection<ValueRow>(VALUES_COLLECTION)
let ready: Promise<unknown> | undefined

function indexes() {
  // eslint-disable-next-line unicorn/no-single-promise-in-promise-methods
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
export async function putValue(ns: Namespace, collection: string, key: string, value: unknown) {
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

export const getValue = async (ns: Namespace, collection: string, key: string) => {
  await indexes()

  return values().findOne({ ...nsOf(ns), collection, key })
}

export function collectionApi(ns: Namespace, name: string): PluginCollection {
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

export function settingProblem(manifest: PluginManifest, key: string, value: unknown) {
  const declared = manifest.settings.find((s) => s.key === key)

  if (!declared || typeof value !== declared.type.replace('enum', 'string')) return true
  if (declared.type === 'enum') return !declared.options!.includes(value as string)
  if (declared.type === 'string') return (value as string).length > 280

  return declared.type === 'number' && !Number.isFinite(value)
}

export async function readSettings(ns: Namespace, manifest: PluginManifest) {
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

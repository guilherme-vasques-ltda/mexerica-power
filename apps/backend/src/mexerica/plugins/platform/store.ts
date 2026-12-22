import { randomUUID } from 'node:crypto'

import { db } from '@/lib/db'

import { SCOPE_KINDS } from '@mexerica/plugin-sdk'

import type { PluginManifest } from '@mexerica/plugin-sdk'

export const COLLECTION = 'mexerica_plugin_instances'
export const MAX_ENTRIES = 64
export const MAX_CONSENTS = 16

export const DESIRED = ['inactive', 'active', 'revoked'] as const
export const EFFECTIVE = [
  'inactive',
  'activating',
  'active',
  'deactivating',
  'error',
  'incompatible',
] as const
type ScopeKind = (typeof SCOPE_KINDS)[number]
export type Permission = PluginManifest['permissions'][number]

export type Desired = (typeof DESIRED)[number]
export type Effective = (typeof EFFECTIVE)[number]

/** One row per team, plugin, instance and subject. A personal or Bot subject always names its owner. */
export type InstanceKey = {
  teamId: string
  pluginId: string
  instanceId: string
  subjectKind: ScopeKind
  subjectId: string
}

export type Consent = { by: string; at: Date; fingerprint: string }

export type InstanceRow = InstanceKey & {
  _id: string
  ownerUserId?: string
  desired: Desired
  effective: Effective
  revision: number
  /** Raised by the first write of every switch-off; work tagged with an older one is refused. */
  generation: number
  /** The last operation id applied, so a repeated one is recognised. */
  lastOperation?: string
  declaration: { version: string; fingerprint: string }
  /** Operation:resource pairs this subject approved. Empty until someone grants. */
  approved: string[]
  /** Operation:resource pairs this subject refused. A denial outlives every switch of state. */
  denied: string[]
  consents: Consent[]
  createdAt: Date
  updatedAt: Date
}

export type InstanceInit = InstanceKey & {
  ownerUserId?: string
  declaration: InstanceRow['declaration']
  approved?: string[]
  denied?: string[]
  consents?: Consent[]
}

export type InstancePatch = Partial<
  Pick<
    InstanceRow,
    | 'desired'
    | 'effective'
    | 'declaration'
    | 'approved'
    | 'denied'
    | 'consents'
    | 'generation'
    | 'lastOperation'
  >
>

/** A missing row is a fact; a database failure throws and is never turned into one. */
export type Lookup = { found: false } | { found: true; row: InstanceRow }

export class PluginStoreConflict extends Error {
  constructor(message = 'plugin instance revision conflict') {
    super(message)
    this.name = 'PluginStoreConflict'
  }
}

export class PluginStoreCorrupt extends Error {
  constructor() {
    super('plugin instance row is not valid')
    this.name = 'PluginStoreCorrupt'
  }
}

export type PluginStore = { get(key: InstanceKey): Promise<Lookup> }

const instances = () => db().collection<InstanceRow>(COLLECTION)
const KEY_FIELDS = ['teamId', 'pluginId', 'instanceId', 'subjectKind', 'subjectId'] as const
let ready: Promise<unknown> | undefined

function indexes() {
  ready ??= Promise.all([
    instances().createIndex(
      { teamId: 1, pluginId: 1, instanceId: 1, subjectKind: 1, subjectId: 1 },
      { unique: true },
    ),
    instances().createIndex({ ownerUserId: 1 }, { sparse: true }),
  ]).catch((err: unknown) => {
    ready = undefined
    throw err
  })

  return ready
}

/** Team ids are stored in their canonical lowercase form, whatever case the caller wrote. */
export const canonicalTeam = (teamId: string) => teamId.toLowerCase()

const keyOf = (key: InstanceKey): InstanceKey => ({
  ...(Object.fromEntries(KEY_FIELDS.map((field) => [field, key[field]])) as InstanceKey),
  teamId: canonicalTeam(key.teamId),
})
const text = (value: unknown, max = 200): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= max
const strings = (value: unknown, max: number): value is string[] =>
  Array.isArray(value) && value.length <= max && value.every((v) => text(v))

function valid(row: unknown): row is InstanceRow {
  const r = row as Partial<InstanceRow> | null

  return (
    !!r &&
    text(r._id) &&
    KEY_FIELDS.every((field) => text(r[field])) &&
    (SCOPE_KINDS as readonly string[]).includes(r.subjectKind!) &&
    (r.ownerUserId === undefined || text(r.ownerUserId)) &&
    (DESIRED as readonly string[]).includes(r.desired!) &&
    (EFFECTIVE as readonly string[]).includes(r.effective!) &&
    Number.isSafeInteger(r.revision) &&
    r.revision! >= 1 &&
    Number.isSafeInteger(r.generation) &&
    r.generation! >= 0 &&
    (r.lastOperation === undefined || text(r.lastOperation)) &&
    text(r.declaration?.version) &&
    text(r.declaration?.fingerprint) &&
    strings(r.approved, MAX_ENTRIES) &&
    strings(r.denied, MAX_ENTRIES) &&
    Array.isArray(r.consents) &&
    r.consents.length <= MAX_CONSENTS &&
    r.consents.every((c) => text(c?.by) && text(c?.fingerprint) && c.at instanceof Date)
  )
}

function checked(patch: InstancePatch) {
  const bad =
    (patch.approved && !strings(patch.approved, MAX_ENTRIES)) ||
    (patch.denied && !strings(patch.denied, MAX_ENTRIES)) ||
    (patch.consents && patch.consents.length > MAX_CONSENTS)

  if (bad) throw new RangeError('plugin instance field exceeds its limit')
}

export const pluginStore = {
  async get(key: InstanceKey): Promise<Lookup> {
    await indexes()
    const row = await instances().findOne(keyOf(key))

    if (!row) return { found: false }
    if (!valid(row)) throw new PluginStoreCorrupt()

    return { found: true, row }
  },

  /** Starts inactive, with no approval. A second create of the same key is a conflict. */
  async create(init: InstanceInit): Promise<InstanceRow> {
    await indexes()
    checked(init)
    const now = new Date()
    const row: InstanceRow = {
      ...keyOf(init),
      _id: randomUUID(),
      ...(init.ownerUserId ? { ownerUserId: init.ownerUserId } : {}),
      desired: 'inactive',
      effective: 'inactive',
      revision: 1,
      generation: 0,
      declaration: init.declaration,
      approved: init.approved ?? [],
      denied: init.denied ?? [],
      consents: init.consents ?? [],
      createdAt: now,
      updatedAt: now,
    }

    if (!valid(row)) throw new RangeError('plugin instance is not valid')
    try {
      await instances().insertOne(row)
    } catch (error) {
      if ((error as { code?: number }).code === 11000) throw new PluginStoreConflict()
      throw error
    }

    return row
  },

  /** Writes only if the row is still at `revision`; a later writer gets a conflict. */
  async update(key: InstanceKey, revision: number, patch: InstancePatch): Promise<InstanceRow> {
    await indexes()
    checked(patch)
    const row = await instances().findOneAndUpdate(
      { ...keyOf(key), revision },
      { $set: { ...patch, updatedAt: new Date() }, $inc: { revision: 1 } },
      { returnDocument: 'after' },
    )

    if (!row) throw new PluginStoreConflict()
    if (!valid(row)) throw new PluginStoreCorrupt()

    return row
  },

  /** Removes the instance row only. Stored values, secrets and the activity log stay. */
  async remove(key: InstanceKey, revision: number): Promise<void> {
    await indexes()
    const { deletedCount } = await instances().deleteOne({ ...keyOf(key), revision })

    if (!deletedCount) throw new PluginStoreConflict()
  },

  async forTeam(teamId: string): Promise<InstanceRow[]> {
    await indexes()
    const rows = await instances()
      .find({ teamId: canonicalTeam(teamId) })
      .toArray()

    if (!rows.every(valid)) throw new PluginStoreCorrupt()

    return rows
  },
}

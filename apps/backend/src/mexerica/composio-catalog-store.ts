import { Binary } from 'mongodb'
import { z } from 'zod'

import { db } from '@/lib/db'

import { toolkitSlug } from './composio-catalog'

/**
 * The provider's catalog as this server last read it, kept in the database so a restart or a
 * second instance answers from it at once, with each service's logo beside it. Only the daily
 * refresh writes here; the screens only read.
 */

/** A provider row as read, with a missing description or logo kept as empty text. */
export const catalogRowSchema = z.object({
  slug: toolkitSlug,
  name: z.string(),
  type: z.enum(['native', 'custom']),
  no_auth: z.boolean().optional(),
  auth_schemes: z.array(z.string()).optional(),
  composio_managed_auth_schemes: z.array(z.string()).optional(),
  meta: z.object({
    description: z
      .string()
      .nullish()
      .transform((value) => value ?? ''),
    logo: z
      .string()
      .nullish()
      .transform((value) => value ?? ''),
    categories: z.unknown(),
  }),
})
export type CatalogRow = z.infer<typeof catalogRowSchema>

export type CatalogSnapshot = {
  rows: CatalogRow[]
  readAt: Date
  /** Each kept logo's version, by service, for the address the apps load it from. */
  logos: Map<string, string>
}

export type StoredLogo = { url: string; version: string; contentType: string; data: Uint8Array }

export type CatalogStore = {
  read(): Promise<CatalogSnapshot | null>
  save(rows: CatalogRow[], readAt: Date): Promise<void>
  /** Takes the refresh for this instance until `until`, unless another one holds it. */
  claim(now: Date, until: Date): Promise<boolean>
  release(): Promise<void>
  /** The source address each kept logo was read from, by service. */
  logoSources(): Promise<Map<string, string>>
  saveLogo(slug: string, logo: StoredLogo, readAt: Date): Promise<void>
  dropLogos(keep: readonly string[]): Promise<void>
  readLogo(slug: string): Promise<StoredLogo | null>
}

type CatalogDoc = { _id: string; rows?: CatalogRow[]; readAt?: Date; leaseUntil?: Date }
type LogoDoc = {
  _id: string
  url: string
  version: string
  contentType: string
  data: Binary
  readAt: Date
}

const catalog = () => db().collection<CatalogDoc>('mexerica_composio_catalog')
const logos = () => db().collection<LogoDoc>('mexerica_composio_catalog_logos')

export function mongoCatalogStore(): CatalogStore {
  return {
    async read() {
      const doc = await catalog().findOne({ _id: 'native' })

      if (!doc?.rows || !doc.readAt) return null
      const versions = await logos()
        .find({}, { projection: { version: 1 } })
        .toArray()

      return {
        rows: doc.rows,
        readAt: doc.readAt,
        logos: new Map(versions.map(({ _id, version }) => [_id, version])),
      }
    },
    async save(rows, readAt) {
      await catalog().updateOne({ _id: 'native' }, { $set: { rows, readAt } }, { upsert: true })
    },
    async claim(now, until) {
      try {
        await catalog().updateOne(
          {
            _id: 'lease',
            $or: [{ leaseUntil: { $lte: now } }, { leaseUntil: { $exists: false } }],
          },
          { $set: { leaseUntil: until } },
          { upsert: true },
        )

        return true
      } catch (error) {
        // Another instance holds the lease: the upsert hits the existing document's id.
        if ((error as { code?: number }).code === 11000) return false
        throw error
      }
    },
    async release() {
      await catalog().updateOne({ _id: 'lease' }, { $set: { leaseUntil: new Date(0) } })
    },
    async logoSources() {
      const found = await logos()
        .find({}, { projection: { url: 1 } })
        .toArray()

      return new Map(found.map(({ _id, url }) => [_id, url]))
    },
    async saveLogo(slug, logo, readAt) {
      await logos().updateOne(
        { _id: slug },
        { $set: { ...logo, data: new Binary(logo.data), readAt } },
        { upsert: true },
      )
    },
    async dropLogos(keep) {
      await logos().deleteMany({ _id: { $nin: [...keep] } })
    },
    async readLogo(slug) {
      const doc = await logos().findOne({ _id: slug })

      return doc
        ? {
            url: doc.url,
            version: doc.version,
            contentType: doc.contentType,
            data: doc.data.buffer,
          }
        : null
    },
  }
}

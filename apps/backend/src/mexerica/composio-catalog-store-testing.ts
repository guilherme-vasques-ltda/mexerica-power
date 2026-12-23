import type {
  CatalogRow,
  CatalogSnapshot,
  CatalogStore,
  StoredLogo,
} from './composio-catalog-store'

/** The stored catalog in memory, for tests. */
export function memoryCatalogStore(): CatalogStore & { leaseUntil: Date | null } {
  let catalog: { rows: CatalogRow[]; readAt: Date } | null = null
  const logos = new Map<string, StoredLogo>()

  return {
    leaseUntil: null,
    read(): Promise<CatalogSnapshot | null> {
      return Promise.resolve(
        catalog && {
          ...catalog,
          logos: new Map([...logos].map(([slug, { version }]) => [slug, version])),
          tones: new Map(
            [...logos].flatMap(([slug, { tone }]) => (tone ? [[slug, tone] as const] : [])),
          ),
        },
      )
    },
    save(rows, readAt) {
      catalog = { rows, readAt }

      return Promise.resolve()
    },
    claim(now, until) {
      if (this.leaseUntil && this.leaseUntil > now) return Promise.resolve(false)
      this.leaseUntil = until

      return Promise.resolve(true)
    },
    release() {
      this.leaseUntil = null

      return Promise.resolve()
    },
    logoSources() {
      return Promise.resolve(new Map([...logos].map(([slug, { url }]) => [slug, url])))
    },
    saveLogo(slug, logo) {
      logos.set(slug, logo)

      return Promise.resolve()
    },
    dropLogos(keep) {
      for (const slug of logos.keys()) if (!keep.includes(slug)) logos.delete(slug)

      return Promise.resolve()
    },
    readLogo(slug) {
      return Promise.resolve(logos.get(slug) ?? null)
    },
  }
}

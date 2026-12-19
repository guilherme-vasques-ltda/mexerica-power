// The Skills page lists each skill with the description in its SKILL.md. Reading
// them one after another made the page wait on one storage download per skill on
// every load. Here they are read a few at a time, and each version of a SKILL.md
// (its key and ETag) is read once per server, so an unchanged skill costs nothing.
import { mapPool } from '@/lib/concurrency'
import { BRAND_NAME, brandText, pluginsBrandText } from '@/mexerica/brand'

export type SkillMdRef = {
  name: string
  /** Full storage key of the SKILL.md. */
  key: string
  etag: string
}

const CONCURRENCY = 8
const MAX_CACHED = 5000
const cache = new Map<string, string | null>()

const cacheKey = (ref: SkillMdRef) => `${ref.key}\u0000${ref.etag}`

function remember(key: string, description: string | null) {
  cache.delete(key)
  cache.set(key, description)
  if (cache.size > MAX_CACHED) {
    const oldest = cache.keys().next().value

    if (oldest !== undefined) cache.delete(oldest)
  }
}

/** Each skill's description by name; null when it has none or its SKILL.md could not be read. */
export async function readSkillDescriptions(
  refs: SkillMdRef[],
  read: (key: string) => Promise<Buffer>,
  parse: (markdown: string) => string | null,
): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>()
  const missing: SkillMdRef[] = []

  for (const ref of refs) {
    const key = cacheKey(ref)

    if (ref.etag && cache.has(key)) {
      const description = cache.get(key) ?? null

      remember(key, description)
      out.set(ref.name, description)
    } else {
      missing.push(ref)
    }
  }

  await mapPool(missing, CONCURRENCY, async (ref) => {
    try {
      const description = skillDescriptionText(parse((await read(ref.key)).toString('utf8')))

      if (ref.etag) remember(cacheKey(ref), description)
      out.set(ref.name, description)
    } catch {
      out.set(ref.name, null)
    }
  })

  return out
}

// Built-in SKILL.md descriptions are written for the model with the upstream
// product word, also in compounds ("a Nuphos-bound account"). The Skills page
// shows them as written, so they carry the brand name instead.
const PRODUCT_COMPOUND = /(?<![\w.-])Nuphos-(?=[a-z])/g

export function skillDescriptionText(description: string | null): string | null {
  if (description === null) return null

  return pluginsBrandText(brandText(description.replace(PRODUCT_COMPOUND, `${BRAND_NAME}-`)))
}

export function clearSkillDescriptionCache() {
  cache.clear()
}

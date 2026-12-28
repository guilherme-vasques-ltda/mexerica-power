import { z } from 'zod'

import { CATALOG_VERSION, MAX_BLOCK_BYTES, MAX_FALLBACK_LENGTH, utf8ByteLength } from './limits.mjs'

const BLOCK_TYPE_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export function formatBlockId(type, version) {
  return `${type}@${version}`
}

export function createBlockDefinition(spec) {
  if (!spec || typeof spec !== 'object') {
    throw new TypeError('Block specification must be an object')
  }
  if (typeof spec.type !== 'string' || !BLOCK_TYPE_RE.test(spec.type)) {
    throw new TypeError(`Invalid block type: ${String(spec.type)}`)
  }
  if (!Number.isInteger(spec.version) || spec.version < 1) {
    throw new TypeError(`Invalid block version for "${spec.type}": ${String(spec.version)}`)
  }
  if (!spec.schema || typeof spec.schema.safeParse !== 'function') {
    throw new TypeError(`Block "${spec.type}" must provide a Zod props schema`)
  }
  if (typeof spec.toMarkdown !== 'function') {
    throw new TypeError(`Block "${spec.type}" must provide a toMarkdown function`)
  }

  const envelopeSchema = z
    .object({
      v: z.literal(CATALOG_VERSION),
      type: z.literal(spec.type),
      props: spec.schema,
      fallback: z.string().max(MAX_FALLBACK_LENGTH).optional(),
    })
    .strict()

  return Object.freeze({
    type: spec.type,
    version: spec.version,
    id: formatBlockId(spec.type, spec.version),
    schema: spec.schema,
    envelopeSchema,
    toMarkdown: spec.toMarkdown,
    limits: Object.freeze({ ...(spec.limits ?? {}) }),
    generatedFallbackOnly: spec.generatedFallbackOnly === true,
  })
}

function formatZodIssues(issues) {
  return issues
    .map((issue) => {
      const path = issue.path.length > 0 ? `${issue.path.join('.')}: ` : ''
      return `${path}${issue.message}`
    })
    .join('; ')
}

function decodeInput(input) {
  if (typeof input === 'string') {
    const bytes = utf8ByteLength(input)
    if (bytes > MAX_BLOCK_BYTES) {
      return {
        ok: false,
        reason: `Block exceeds maximum size of ${MAX_BLOCK_BYTES} bytes (${bytes} bytes)`,
      }
    }
    try {
      return { ok: true, value: JSON.parse(input) }
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'invalid JSON'
      return { ok: false, reason: `Invalid JSON: ${msg}` }
    }
  }

  let serialized
  try {
    serialized = JSON.stringify(input)
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'not JSON-serializable'
    return { ok: false, reason: `Invalid block payload: ${msg}` }
  }

  if (typeof serialized !== 'string') {
    return { ok: false, reason: 'Block must be a JSON object' }
  }

  const bytes = utf8ByteLength(serialized)
  if (bytes > MAX_BLOCK_BYTES) {
    return {
      ok: false,
      reason: `Block exceeds maximum size of ${MAX_BLOCK_BYTES} bytes (${bytes} bytes)`,
    }
  }

  return { ok: true, value: input }
}

export function createCatalog(specs) {
  const byType = new Map()
  const byId = new Map()
  const definitions = []

  for (const rawSpec of specs) {
    const def = rawSpec.envelopeSchema ? rawSpec : createBlockDefinition(rawSpec)
    if (byType.has(def.type)) {
      throw new Error(`Duplicate block type in catalog: ${def.type}`)
    }
    byType.set(def.type, def)
    byId.set(def.id, def)
    definitions.push(def)
  }

  const frozenDefinitions = Object.freeze(definitions)
  const ids = Object.freeze(definitions.map((def) => def.id))

  function getDefinition(typeOrId) {
    return byType.get(typeOrId) ?? byId.get(typeOrId)
  }

  function parseBlock(input, options = {}) {
    const decoded = decodeInput(input)
    if (!decoded.ok) return decoded

    const value = decoded.value
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return { ok: false, reason: 'Block must be a JSON object' }
    }

    if (!Object.prototype.hasOwnProperty.call(value, 'v')) {
      return {
        ok: false,
        reason: `Missing required envelope version "v" (expected ${CATALOG_VERSION})`,
      }
    }
    if (value.v !== CATALOG_VERSION) {
      return {
        ok: false,
        reason: `Unsupported envelope version: ${String(value.v)} (expected ${CATALOG_VERSION})`,
      }
    }

    if (typeof value.type !== 'string' || value.type.length === 0) {
      return { ok: false, reason: 'Missing or invalid block "type"' }
    }

    const def = byType.get(value.type)
    if (!def) {
      return { ok: false, reason: `Unknown block type: ${value.type}` }
    }

    if (options.allowedIds && !options.allowedIds.includes(def.id)) {
      return { ok: false, reason: `Block "${def.id}" is not supported by this client` }
    }

    const parsed = def.envelopeSchema.safeParse(value)
    if (!parsed.success) {
      return { ok: false, reason: formatZodIssues(parsed.error.issues) }
    }

    return { ok: true, block: parsed.data }
  }

  function filterCatalogIds(raw) {
    if (!Array.isArray(raw)) return []
    const seen = new Set()
    for (const item of raw) {
      if (typeof item === 'string' && byId.has(item)) {
        seen.add(item)
      }
    }
    return ids.filter((id) => seen.has(id))
  }

  function toMarkdown(block) {
    if (!block || typeof block !== 'object') {
      throw new TypeError('Block must be an object')
    }
    const def = byType.get(block.type)
    if (!def) {
      throw new Error(`Unknown block type: ${String(block.type)}`)
    }
    return def.toMarkdown(block)
  }

  function fallbackOf(block) {
    const generated = byType.get(block?.type)?.generatedFallbackOnly === true
    if (!generated && typeof block?.fallback === 'string' && block.fallback.trim().length > 0) {
      return block.fallback
    }
    return toMarkdown(block)
  }

  return Object.freeze({
    version: CATALOG_VERSION,
    definitions: frozenDefinitions,
    ids,
    getDefinition,
    filterCatalogIds,
    parseBlock,
    toMarkdown,
    fallbackOf,
  })
}

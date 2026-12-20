import { createHash } from 'node:crypto'

import { CATALOG_IDS, parseBlock } from '@mexerica/chat-ui'

import { withRedis } from '@/lib/redis'

/**
 * Evidence checks `render_ui` drew, by conversation: a transcript keeps an `evidence-check` block
 * only when this server drew it there, since a message sent in from outside can carry any badge.
 * Redis shares them across replicas; without it, this replica's memory does.
 */
const TTL_S = 7 * 24 * 60 * 60
const MAX_LOCAL = 2000
const local = new Set<string>()
const redisKey = (digest: string) => `mexerica:evidence-check:${digest}`

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, item]) => item !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, item]) => [key, canonical(item)]),
    )
  }

  return value
}

/** The digest of a valid `evidence-check` block in one conversation; null for anything else. */
export function evidenceDigest(sessionId: string, value: unknown): string | null {
  const parsed = parseBlock(value, { allowedIds: CATALOG_IDS })

  if (!parsed.ok || parsed.block.type !== 'evidence-check') return null
  const { v, type, props } = parsed.block

  return createHash('sha256')
    .update(JSON.stringify(canonical({ sessionId, v, type, props })))
    .digest('base64url')
}

/** Notes a block `render_ui` validated against the turn's sources. */
export async function rememberEvidenceBlock(sessionId: string, block: unknown): Promise<void> {
  const digest = evidenceDigest(sessionId, block)

  if (!digest) return
  local.delete(digest)
  local.add(digest)
  if (local.size > MAX_LOCAL) {
    const oldest = local.values().next().value

    if (oldest !== undefined) local.delete(oldest)
  }
  await withRedis((client) => client.set(redisKey(digest), '1', 'EX', TTL_S))
}

/** Which of these digests a `render_ui` call on any replica drew. */
export async function knownEvidenceDigests(digests: readonly string[]): Promise<Set<string>> {
  const known = new Set(digests.filter((digest) => local.has(digest)))
  const rest = digests.filter((digest) => !known.has(digest))

  if (rest.length > 0) {
    const found = await withRedis((client) => client.mget(...rest.map(redisKey)))

    found?.forEach((hit, index) => {
      if (hit !== null && rest[index] !== undefined) known.add(rest[index])
    })
  }

  return known
}

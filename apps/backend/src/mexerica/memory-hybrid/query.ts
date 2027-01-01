// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash } from 'node:crypto'

import { config } from '@/config'
import { skipAutomaticRecall } from '@/mexerica/memory-guidance'

import { localEncoder } from './encoder'
import { noteSemanticFallback } from './health'
import { cosine, semanticQuery, validVector } from './rank'

import type { Encoder } from './encoder'

const inFlight = new Map<string, Promise<number[]>>()

// The tool queries facts and Playbooks concurrently. They may share the
// query computation, but never a result set or an earlier turn's vector.
export function beginQuery(query: string, viewer: string, timeout: number) {
  if (!config.memoryEncoderDir || !semanticQuery(query) || skipAutomaticRecall(query)) return
  // A near-identical affirmative can outrank a prohibition. Keep both
  // available to literal search without promoting the opposite by cosine.
  if (
    /(?<!\p{L})(?:não|nao|nunca|jamais|sem|nem|exceto|not|never|without|except|\p{L}+n['’]t)(?!\p{L})/iu.test(
      query.normalize('NFC'),
    )
  )
    return
  const encoder = localEncoder(config.memoryEncoderDir)

  if (!encoder) return
  const key = createHash('sha256')
    .update(JSON.stringify([viewer, query, timeout]))
    .digest('hex')
  let pending = inFlight.get(key)

  if (!pending) {
    pending = encode(encoder, [query], timeout)
      .then(([v]) => v!)
      .finally(() => {
        inFlight.delete(key)
      })
    inFlight.set(key, pending)
  }

  return { encoder, vector: pending }
}

export async function encode(encoder: Encoder, texts: string[], timeout: number) {
  const vectors = await encoder.encode(texts, timeout)

  if (vectors.length !== texts.length || !vectors.every(validVector))
    throw new Error('Invalid memory vectors')

  return vectors
}

// Derived private methods are never a second permanent copy. Rank a bounded
// sample of the already selected methods in memory, never Skill identifiers.
export async function methodMatches(
  query: string,
  viewer: string,
  items: { id: string; text: string }[],
) {
  const sample = items.slice(0, 8)

  if (!sample.length) return []
  const active = beginQuery(query, viewer, 350)

  if (!active) return []
  try {
    const [needle, vectors] = await Promise.all([
      active.vector,
      encode(
        active.encoder,
        sample.map((item) => item.text.slice(0, 200)),
        350,
      ),
    ])

    return sample
      .map((row, i) => ({ id: row.id, score: cosine(needle, vectors[i]!) }))
      .filter((row) => row.score >= 0.55)
      .sort((a, b) => b.score - a.score)
      .map((row) => row.id)
  } catch {
    noteSemanticFallback()

    return []
  }
}

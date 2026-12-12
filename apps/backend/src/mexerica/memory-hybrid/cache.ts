// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash } from 'node:crypto'

import { DIMENSIONS, MODEL, validVector } from './rank'

import type { HybridVector } from './rank'

export const fingerprint = (text: string) => createHash('sha256').update(text).digest('hex')

/** Packed float32 values keep the Mongo cache small and avoid the BSON overhead
 * of hundreds of separate fields. Never include these in APIs or exports. */
export function pack(hash: string, vector: number[]): HybridVector {
  const data = Buffer.alloc(DIMENSIONS * 4)

  for (let i = 0; i < DIMENSIONS; i++) data.writeFloatLE(vector[i]!, i * 4)

  return { model: MODEL, hash, data: data.toString('base64') }
}

export function unpack(hash: string, cached?: HybridVector) {
  if (
    cached?.model !== MODEL ||
    cached.hash !== hash ||
    typeof cached.data !== 'string' ||
    cached.data.length !== ((DIMENSIONS * 4) / 3) * 4
  )
    return
  const bytes = Buffer.from(cached.data, 'base64')

  if (bytes.length !== DIMENSIONS * 4) return
  const vector = Array.from({ length: DIMENSIONS }, (_, i) => bytes.readFloatLE(i * 4))

  return validVector(vector) ? vector : undefined
}

// Writes down which server took each periodic task, and when (MEP-2656).
import { appendFileSync, readFileSync } from 'node:fs'

import { plugin } from 'bun'

import './cli-release-stub.ts'

const TAKEN = "return (await withRedis((c) => c.set(key, replicaId, 'PX', ttlMs, 'NX'))) === 'OK'"

Object.assign(globalThis, {
  e2eClaimed: (key: string, ttlMs: number, won: boolean) => {
    const line = { at: Date.now(), key, ttlMs, won, pid: process.pid }

    appendFileSync(process.env.E2E_CLAIM_LOG!, `${JSON.stringify(line)}\n`)

    return won
  },
})

plugin({
  name: 'e2e-claim-log',
  setup(build) {
    build.onLoad({ filter: /\/lib\/redis\.ts$/ }, ({ path }) => {
      const source = readFileSync(path, 'utf8')

      if (!source.includes(TAKEN)) throw new Error(`The claim is gone from ${path}`)

      return {
        contents: source.replace(
          TAKEN,
          () => `${TAKEN.replace('return ', 'return globalThis.e2eClaimed(key, ttlMs, ')})`,
        ),
        loader: 'ts',
      }
    })
  },
})

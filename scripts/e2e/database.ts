// Reads and writes of the E2E database, where no route does what a scenario needs. The root has
// no mongodb package, so a script runs with the backend's.
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'

import type { Stack } from './stack.ts'

const BACKEND_DIR = resolve(import.meta.dirname, '../../apps/backend')

/** Runs `script` against the database and returns what it printed; it reads its arguments from
 *  process.argv, the first at index 2. */
export function inDatabase(mongoUri: string, script: string, ...args: string[]): string {
  const run = `
    import { MongoClient, ObjectId } from 'mongodb'
    const client = await new MongoClient(process.argv[1]).connect()
    const db = client.db('nuphos_e2e')
    ${script}
    await client.close()`

  return execFileSync('bun', ['-e', run, mongoUri, ...args], { cwd: BACKEND_DIR, timeout: 20_000 })
    .toString()
    .trim()
}

/** Runs `body` with `db` and `args` (the JSON given), and returns what it returns. */
export function mongo(stack: Stack, body: string, args: unknown = null): unknown {
  return JSON.parse(
    inDatabase(
      stack.mongoUri,
      `const args = JSON.parse(process.argv[2])
    const result = await (async () => { ${body} })()
    console.log(JSON.stringify(result ?? null))`,
      JSON.stringify(args),
    ),
  ) as unknown
}

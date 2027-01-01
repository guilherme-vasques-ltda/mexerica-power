import { createHash, randomUUID } from 'node:crypto'
import { mkdir, open, readdir, readFile, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { CookiesSetDetails } from 'electron'

type Scope = { server: string; account: string }
type Values = CookiesSetDetails[]

export type CookieSeal = {
  seal: (plain: string) => Promise<Buffer | null>
  open: (sealed: Buffer) => Promise<string | null>
}

type RecordV1 = { version: 1; scope: Scope; generation: string; cookies: Values }

const LIMIT = 4_000_000
const DIGEST_SIZE = 32
const hash = (value: Buffer | string) => createHash('sha256').update(value).digest()
const diskKey = (scope: Scope) =>
  hash(JSON.stringify([scope.server, scope.account])).toString('hex')
const missing = (error: unknown) =>
  error instanceof Error && 'code' in error && error.code === 'ENOENT'
const read = (path: string) =>
  readFile(path).catch((error) => {
    if (!missing(error)) throw error

    return null
  })

async function put(path: string, payload: Buffer | string, commit = async () => true) {
  const temp = `${path}.tmp`

  await rm(temp, { force: true })
  const handle = await open(temp, 'wx', 0o600)

  try {
    await handle.writeFile(payload)
    await handle.sync()
  } finally {
    await handle.close()
  }
  if (!(await commit())) {
    await rm(temp, { force: true })

    return false
  }
  await rename(temp, path)

  return true
}

function validCookies(data: unknown): data is Values {
  return (
    Array.isArray(data) &&
    data.length <= 1000 &&
    data.every((entry: unknown) => {
      if (!entry || typeof entry !== 'object') return false
      const item = entry as Partial<CookiesSetDetails>

      return (
        typeof item.url === 'string' &&
        typeof item.name === 'string' &&
        typeof item.value === 'string' &&
        typeof item.path === 'string' &&
        typeof item.secure === 'boolean' &&
        typeof item.httpOnly === 'boolean' &&
        (item.domain === undefined || typeof item.domain === 'string') &&
        typeof item.expirationDate === 'number' &&
        Number.isFinite(item.expirationDate) &&
        ['unspecified', 'no_restriction', 'lax', 'strict'].includes(item.sameSite ?? '')
      )
    })
  )
}

export function createCookieVault(root: string, cipher: CookieSeal) {
  let tail = Promise.resolve()
  const paths = (scope: Scope) => {
    const stem = join(root, diskKey(scope))

    return { generation: `${stem}.generation`, cookies: `${stem}.sealed` }
  }
  const queued = <T>(work: () => Promise<T>) => {
    const next = tail.then(work)

    tail = next.then(
      () => undefined,
      () => undefined,
    )

    return next
  }
  const init = () => mkdir(root, { recursive: true, mode: 0o700 })

  async function erase(paths: { generation: string; cookies: string }) {
    await init()
    const generation = randomUUID()

    await put(paths.generation, generation)
    await rm(paths.cookies, { force: true })
    await rm(`${paths.cookies}.tmp`, { force: true })

    return generation
  }

  return {
    open(scope: Scope, signal: AbortSignal) {
      return queued(async () => {
        const files = paths(scope)
        const generation = (await read(files.generation))?.toString('utf8')
        const sealed = await read(files.cookies)

        if (signal.aborted) return null
        if (!generation || !sealed) {
          return { generation: sealed ? await erase(files) : (generation ?? null), cookies: [] }
        }
        const content = sealed.subarray(DIGEST_SIZE)

        if (
          sealed.length > LIMIT ||
          sealed.length <= DIGEST_SIZE ||
          !hash(content).equals(sealed.subarray(0, DIGEST_SIZE))
        ) {
          return { generation: await erase(files), cookies: [] }
        }
        const plain = await cipher.open(content)

        if (plain === null || signal.aborted) return null
        let saved: Partial<RecordV1>

        try {
          saved = JSON.parse(plain) as Partial<RecordV1>
        } catch {
          return { generation: await erase(files), cookies: [] }
        }
        if (
          !saved ||
          saved.version !== 1 ||
          saved.scope?.server !== scope.server ||
          saved.scope?.account !== scope.account ||
          saved.generation !== generation ||
          !validCookies(saved.cookies)
        ) {
          return { generation: await erase(files), cookies: [] }
        }

        return { generation, cookies: saved.cookies }
      })
    },
    save(
      scope: Scope,
      expected: string | null,
      snapshot: () => Promise<Values | null>,
      signal: AbortSignal,
    ) {
      return queued(async () => {
        if (signal.aborted) return null
        const files = paths(scope)
        const matches = async () =>
          ((await read(files.generation))?.toString('utf8') ?? null) === expected

        if (!(await matches()) || signal.aborted) return null
        const cookies = await snapshot()

        if (signal.aborted || !validCookies(cookies)) return null
        const generation = expected ?? randomUUID()
        const value: RecordV1 = { version: 1, scope, generation, cookies }
        const sealed = await cipher.seal(JSON.stringify(value))

        if (!sealed || sealed.length > LIMIT - DIGEST_SIZE || signal.aborted || !(await matches()))
          return null
        await init()
        if (!expected) await put(files.generation, generation)
        if (signal.aborted) return null
        const written = await put(
          files.cookies,
          Buffer.concat([hash(sealed), sealed]),
          async () => {
            const current = (await read(files.generation))?.toString('utf8')

            return !signal.aborted && current === generation
          },
        )

        return written ? generation : null
      })
    },
    erase: (scope: Scope) => queued(() => erase(paths(scope))),
    keepOnly: (scope: Scope) =>
      queued(async () => {
        await init()
        for (const name of await readdir(root))
          if (!name.startsWith(`${diskKey(scope)}.`)) await rm(join(root, name), { force: true })
      }),
  }
}

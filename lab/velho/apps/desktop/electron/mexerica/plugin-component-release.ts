// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
//
// What a component release is (MEP-980): its version and files as a signed feed names them, the
// errors the store reports, and the one download helper. plugin-components.ts keeps them.
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { signedByRelease } from './release-signing.ts'

export const COMPONENT_DOWNLOADS = 'https://download.mexerica.app'

export const MAX_FEED_BYTES = 64 * 1024
const MAX_FILES = 16

export const SEMVER = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/u
const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u
const SHA256 = /^[a-f0-9]{64}$/u

export type ComponentFile = { name: string; sha256: string; size: number }
export type ComponentRelease = { version: string; files: ComponentFile[] }

export type ComponentSpec = {
  id: string
  /** The folder on the download site; the feed is `<path>/latest.json`, a version's files `<path>/<version>/<name>`. */
  path: string
  /** The file the app runs. */
  entry: string
  /** The version this app knows by checksum, installed when the site has no signed feed yet. */
  bundled: ComponentRelease
  /** The largest file accepted. */
  maxFileBytes: number
  /** Notes written beside a version's files, such as its license and source. */
  extras?: (release: ComponentRelease) => Record<string, string>
}

export type ComponentState = {
  installed?: ComponentRelease
  previous?: ComponentRelease
}

export type Fetch = (
  url: string,
  init?: { signal?: AbortSignal; redirect?: 'error' | 'follow' },
) => Promise<{
  ok: boolean
  status: number
  headers?: { get(name: string): string | null }
  body?: { getReader(): ReadableStreamDefaultReader<Uint8Array> } | null
  arrayBuffer(): Promise<ArrayBuffer>
}>

export type ComponentDeps = {
  fetch?: Fetch
  timeoutMs?: number
  publicKey?: string
  base?: string
  /** Followed only where the bytes are pinned by checksum, as a release host redirects. */
  redirect?: 'follow'
}

export type ComponentErrorCode =
  | 'not-installed'
  | 'unsigned'
  | 'invalid-feed'
  | 'older'
  | 'download'
  | 'checksum'
  | 'no-previous'
  | 'unsupported'
  | 'foreign'

export class ComponentError extends Error {
  readonly code: ComponentErrorCode

  constructor(code: ComponentErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

const parts = (version: string) => version.split('.').map(Number)

/** Whether `a` is newer than `b`. */
export function newerVersion(a: string, b: string): boolean {
  const [x, y] = [parts(a), parts(b)]

  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]

  return false
}

/** A feed or state entry as this app accepts it, or null: names stay inside the version folder. */
function parseFile(file: unknown, maxFileBytes: number): ComponentFile | null {
  const { name, sha256, size } = (file ?? {}) as Record<string, unknown>

  if (typeof name !== 'string' || !FILE_NAME.test(name)) return null
  if (typeof sha256 !== 'string' || !SHA256.test(sha256)) return null
  if (typeof size !== 'number' || !Number.isInteger(size) || size < 0 || size > maxFileBytes)
    return null

  return { name, sha256, size }
}

export function parseRelease(value: unknown, maxFileBytes: number): ComponentRelease | null {
  if (!value || typeof value !== 'object') return null
  const { version, files } = value as { version?: unknown; files?: unknown }

  if (typeof version !== 'string' || !SEMVER.test(version)) return null
  if (!Array.isArray(files) || files.length === 0 || files.length > MAX_FILES) return null
  const out = files.map((file: unknown) => parseFile(file, maxFileBytes))

  if (out.some((file) => !file)) return null
  const names = new Set(out.map((file) => file?.name))

  return names.size === out.length ? { version, files: out as ComponentFile[] } : null
}

export async function download(
  url: string,
  deps: ComponentDeps,
  max: number,
): Promise<Buffer | null> {
  const fetchImpl: Fetch = deps.fetch ?? fetch
  const response = await fetchImpl(url, {
    signal: AbortSignal.timeout(deps.timeoutMs ?? 60_000),
    redirect: deps.redirect ?? 'error',
  }).catch(() => {
    throw new ComponentError('download', `could not download ${url}`)
  })

  if (response.status === 404) return null
  if (!response.ok)
    throw new ComponentError('download', `${url} answered HTTP ${String(response.status)}`)
  const tooLarge = () => new ComponentError('download', `${url} is too large`)

  if (Number(response.headers?.get('content-length') ?? 0) > max) throw tooLarge()
  if (!response.body) {
    const bytes = Buffer.from(await response.arrayBuffer())

    if (bytes.length > max) throw tooLarge()

    return bytes
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0

  for (;;) {
    const { done, value } = await reader.read().catch(() => {
      throw new ComponentError('download', `could not download ${url}`)
    })

    if (done) return Buffer.concat(chunks)
    total += value.length
    if (total > max) {
      await reader.cancel().catch(() => {})
      throw tooLarge()
    }
    chunks.push(value)
  }
}

export const sameRelease = (a: ComponentRelease, b: ComponentRelease) =>
  a.version === b.version &&
  a.files.length === b.files.length &&
  a.files.every(
    (file, i) =>
      file.name === b.files[i].name &&
      file.sha256 === b.files[i].sha256 &&
      file.size === b.files[i].size,
  )

/** The release a feed names once its release signature for that file checks out. */
export function verifiedRelease(
  name: string,
  bytes: Buffer,
  signature: string,
  maxFileBytes: number,
  publicKey?: string,
): ComponentRelease {
  if (!signedByRelease(name, bytes, signature, publicKey))
    throw new ComponentError('unsigned', `${name} is not signed with the release key`)
  let parsed: unknown

  try {
    parsed = JSON.parse(bytes.toString('utf8'))
  } catch {
    parsed = null
  }
  const release = parseRelease(parsed, maxFileBytes)

  if (!release) throw new ComponentError('invalid-feed', `${name} is not a valid release`)

  return release
}

const FEED_PROOF = '.feed.json'

/** Keeps the signed feed beside the version it named, so the version can be proven before a run. */
export function writeFeedProof(dir: string, bytes: Buffer, signature: string) {
  const proof = { bytes: bytes.toString('base64'), signature }

  writeFileSync(path.join(dir, FEED_PROOF), JSON.stringify(proof), { mode: 0o600 })
}

export function readFeedProof(dir: string): { bytes: Buffer; signature: string } | null {
  try {
    const { bytes, signature } = JSON.parse(
      readFileSync(path.join(dir, FEED_PROOF), 'utf8'),
    ) as Record<string, unknown>

    if (typeof bytes !== 'string' || typeof signature !== 'string') return null

    return { bytes: Buffer.from(bytes, 'base64'), signature }
  } catch {
    return null
  }
}

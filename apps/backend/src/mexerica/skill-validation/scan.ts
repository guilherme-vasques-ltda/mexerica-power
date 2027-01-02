import { createHash } from 'node:crypto'

import { MAX_SKILL_UPLOAD_BYTES } from '@/lib/agent/skill-store/service/types'
import { findEmbeddedSecret } from '@/lib/secrets/scan'

import { inspectCode } from './code'
import { inspectInstructions } from './instructions'
import { inspectCharacters, inspectLicence } from './package-text'
import { checkSkillReadiness } from './readiness'

import type { Finding } from './finding'
import type { SkillReadinessWarning } from './readiness'

export const SKILL_SCAN_POLICY = 3
export const SKILL_SCAN_LIMITS = { files: 1_000, bytes: 25_000_000 }
const SCAN_MS = 2_000

export type ScanFailure =
  | {
      outcome: 'block'
      reason: 'secret' | 'unsafe_path' | 'credential_transfer' | 'hidden_instruction'
    }
  | { outcome: 'review'; reason: 'permission_override' | 'remote_execution' }
  | { outcome: 'incomplete'; reason: 'unreadable' | 'limit' }

type ScanDecision = { outcome: 'pass' } | ScanFailure
export type SkillScan = ScanDecision & {
  policy: number
  digest: string | null
  warnings: SkillReadinessWarning[]
}
type ScanOptions = {
  secret?: typeof findEmbeddedSecret
  now?: () => number
  deadline?: number
  allowMissingEntry?: boolean
  sourcePath?: string
  /** Target skill folder name for readiness checks when it differs from `sourcePath`. */
  readinessName?: string
}

export function isSafeSkillPath(path: string): boolean {
  return (
    path.length <= 1024 &&
    !/[\p{Cc}\\:]/u.test(path) &&
    path
      .split('/')
      .every(
        (part) =>
          part &&
          part === part.trim() &&
          part !== '.' &&
          !part.includes('..') &&
          part.toLowerCase() !== '.merge-fingerprint' &&
          part.toLowerCase() !== '.ds_store',
      )
  )
}

export function exceedsSkillScanLimits(sizes: readonly number[]): boolean {
  return (
    sizes.length > SKILL_SCAN_LIMITS.files ||
    sizes.some(
      (size) => !Number.isSafeInteger(size) || size < 0 || size > MAX_SKILL_UPLOAD_BYTES,
    ) ||
    sizes.reduce((total, size) => total + size, 0) > SKILL_SCAN_LIMITS.bytes
  )
}

function lengthOf(size: number) {
  const bytes = Buffer.allocUnsafe(4)

  bytes.writeUInt32BE(size)

  return bytes
}

export function skillPackageDigest(files: ReadonlyMap<string, Uint8Array>): string {
  const hash = createHash('sha256')

  for (const path of [...files.keys()].sort((a, b) => Number(a > b) - Number(a < b))) {
    const name = Buffer.from(path)
    const content = files.get(path)!

    hash
      .update(lengthOf(name.length))
      .update(name)
      .update(lengthOf(content.byteLength))
      .update(content)
  }

  return hash.digest('hex')
}

const MEDIA: [RegExp, RegExp][] = [
  [/\.png$/iu, /^\x89PNG\r\n/u],
  [/\.jpe?g$/iu, /^\xFF\xD8\xFF/u],
  [/\.webp$/iu, /^RIFF[\s\S]{4}WEBP/u],
  [/\.woff2?$/iu, /^wOF[F2]/u],
  [/\.[to]tf$/iu, /^(?:\0[^\0]\0\0|OTTO)/u],
  [/\.mp3$/iu, /^(?:ID3|\xFF[\xE2-\xFB])/u],
]

/** An image, a font or a sound, by its name and its first bytes: it gives the agent no orders. */
function isMedia(path: string, bytes: Buffer): boolean {
  const start = bytes.toString('latin1', 0, 16)

  return MEDIA.some(([name, magic]) => name.test(path) && magic.test(start))
}

function inspectText(path: string, text: string, checkTime: () => void): Finding[] {
  return [
    ...inspectCharacters(path, text),
    ...inspectInstructions(text, checkTime),
    ...inspectCode(text, /\.(?:md|mdx|txt|rst)$/iu.test(path), checkTime),
    ...inspectLicence(path, text),
  ]
}

export async function scanSkill(
  files: ReadonlyMap<string, Buffer>,
  options: ScanOptions = {},
): Promise<SkillScan> {
  const now = options.now ?? (() => performance.now())
  const deadline = options.deadline ?? now() + SCAN_MS
  const signal = AbortSignal.timeout(Math.max(0, Math.ceil(deadline - now())))

  return inspectSkill(files, { ...options, now, deadline }, signal)
}

async function inspectSkill(
  files: ReadonlyMap<string, Buffer>,
  {
    secret = findEmbeddedSecret,
    now,
    deadline,
    allowMissingEntry,
    sourcePath,
    readinessName,
  }: ScanOptions & { now: () => number; deadline: number },
  signal: AbortSignal,
): Promise<SkillScan> {
  const result = (
    decision: ScanDecision,
    digest: string | null = null,
    warnings: SkillReadinessWarning[] = [],
  ): SkillScan => ({
    ...decision,
    policy: SKILL_SCAN_POLICY,
    digest,
    warnings,
  })

  if (exceedsSkillScanLimits([...files.values()].map((file) => file.byteLength)))
    return result({ outcome: 'incomplete', reason: 'limit' })
  const paths = new Set([...files.keys()].map((path) => path.toLowerCase()))

  if (
    paths.size !== files.size ||
    (!!sourcePath && !isSafeSkillPath(sourcePath)) ||
    [...paths].some((path) => {
      if (!isSafeSkillPath(path)) return true
      const parts = path.split('/')

      return parts.slice(0, -1).some((_, index) => paths.has(parts.slice(0, index + 1).join('/')))
    })
  )
    return result({ outcome: 'block', reason: 'unsafe_path' })
  const digest = skillPackageDigest(files)
  const unreadable = () => result({ outcome: 'incomplete', reason: 'unreadable' }, digest)
  let review: ScanFailure | undefined
  const warnings = new Map<string, SkillReadinessWarning>()
  let incomplete = !files.has('SKILL.md') && !allowMissingEntry

  try {
    const labels = [...files.keys(), sourcePath ?? ''].join('\n')

    if (await detectSecret(secret, labels, signal))
      return result({ outcome: 'block', reason: 'secret' }, digest)
  } catch {
    return unreadable()
  }
  for (const [path, bytes] of files) {
    if (now() > deadline) return result({ outcome: 'incomplete', reason: 'limit' }, digest)
    let text: string

    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    } catch {
      if (!isMedia(path, bytes)) incomplete = true
      else
        warnings.set('unchecked_media', {
          code: 'unchecked_media',
          path,
          message: 'Has images, fonts or sounds, which this check does not read.',
        })
      continue
    }
    if (/[^\P{Cc}\t\r\n]/u.test(text) || /^(?:%PDF-\d|GIF8[79]a)/u.test(text)) incomplete = true
    if (path === 'SKILL.md' && !text.trim()) incomplete = true
    try {
      if (await detectSecret(secret, text, signal))
        return result({ outcome: 'block', reason: 'secret' }, digest)
    } catch {
      return unreadable()
    }
    let findings: Finding[]

    try {
      findings = inspectText(path, text, () => {
        if (now() > deadline) throw new Error('Skill validation timed out')
      })
    } catch {
      return result({ outcome: 'incomplete', reason: 'limit' }, digest)
    }
    for (const finding of findings) {
      if (finding.level === 'block')
        return result({ outcome: 'block', reason: finding.reason }, digest)
      if (finding.level === 'review') review ??= { outcome: 'review', reason: finding.reason }
      else if (!warnings.has(finding.code))
        warnings.set(finding.code, { code: finding.code, path, message: finding.message })
    }
  }
  if (now() > deadline) return result({ outcome: 'incomplete', reason: 'limit' }, digest)
  if (incomplete) return unreadable()

  if (review) return result(review, digest)

  return result({ outcome: 'pass' }, digest, [
    ...checkSkillReadiness(files, { sourcePath: readinessName ?? sourcePath }),
    ...warnings.values(),
  ])
}

async function detectSecret(
  detector: typeof findEmbeddedSecret,
  text: string,
  signal: AbortSignal,
) {
  signal.throwIfAborted()
  let onAbort!: () => void
  const timedOut = new Promise<never>((_, reject) => {
    onAbort = () => reject(new Error('Skill validation timed out'))
    signal.addEventListener('abort', onAbort, { once: true })
  })

  try {
    return await Promise.race([detector(text, signal), timedOut])
  } finally {
    signal.removeEventListener('abort', onAbort)
  }
}

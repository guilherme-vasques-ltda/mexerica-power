import { createHash } from 'node:crypto'

import { MAX_SKILL_UPLOAD_BYTES } from '@/lib/agent/skill-store/service/types'
import { findEmbeddedSecret } from '@/lib/secrets/scan'

import { inspectCode } from './code'
import { inspectInstructions, inspectUnseen } from './instructions'
import { isMedia, isSvg, readableText } from './media'
import { inspectCharacters, inspectLicence } from './package-text'
import { checkSkillReadiness } from './readiness'
import { readSvg } from './svg'

import type { Finding } from './finding'
import type { SkillReadinessWarning } from './readiness'

export const SKILL_SCAN_POLICY = 5
export const SKILL_SCAN_LIMITS = { files: 1_000, bytes: 25_000_000 }
const SCAN_MS = 2_000

export type ScanFailure = { path?: string } & (
  | {
      outcome: 'block'
      reason: 'secret' | 'unsafe_path' | 'credential_transfer' | 'hidden_instruction'
    }
  | { outcome: 'review'; reason: 'permission_override' | 'remote_execution' | 'active_image' }
  | { outcome: 'incomplete'; reason: 'unreadable' | 'limit' }
)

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

/** What the check finds in the words of one file. */
export function inspectText(path: string, text: string, checkTime: () => void): Finding[] {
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
  // A person may accept `remote_execution`, so it never stands in for a reason they may not.
  const refuse = (failure: ScanFailure) => {
    if (!review || review.reason === 'remote_execution') review = failure
  }
  const warnings = new Map<string, SkillReadinessWarning>()
  let incomplete = !files.has('SKILL.md') && !allowMissingEntry
  const warnMedia = (path: string) =>
    warnings.set('unchecked_media', {
      code: 'unchecked_media',
      path,
      message: 'Has images, fonts or sounds, which this check does not look at.',
    })
  const checkTime = () => {
    if (now() > deadline) throw new Error('Skill validation timed out')
  }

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

    if (isMedia(path, bytes)) {
      text = readableText(bytes)
      warnMedia(path)
    } else {
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      } catch {
        incomplete = true
        continue
      }
      if (/[^\P{Cc}\t\r\n]/u.test(text) || /^(?:%PDF-\d|GIF8[79]a)/u.test(text)) incomplete = true
    }
    if (path === 'SKILL.md' && !text.trim()) incomplete = true
    try {
      if (await detectSecret(secret, text, signal))
        return result({ outcome: 'block', reason: 'secret', path }, digest)
    } catch {
      return unreadable()
    }
    let findings: Finding[]

    try {
      findings = inspectText(path, text, checkTime)
      if (isSvg(path, text)) {
        const { drawing, words } = readSvg(text, checkTime)

        findings.push(...inspectUnseen(words, checkTime), ...inspectCharacters(path, words))
        if (drawing) warnMedia(path)
        else refuse({ outcome: 'review', reason: 'active_image', path })
      }
    } catch {
      return result({ outcome: 'incomplete', reason: 'limit' }, digest)
    }
    for (const finding of findings) {
      if (finding.level === 'block')
        return result({ outcome: 'block', reason: finding.reason, path }, digest)
      if (finding.level === 'review') refuse({ outcome: 'review', reason: finding.reason, path })
      else if (!warnings.has(finding.code))
        warnings.set(finding.code, { code: finding.code, path, message: finding.message })
    }
  }
  if (now() > deadline) return result({ outcome: 'incomplete', reason: 'limit' }, digest)
  if (incomplete) return unreadable()


  return result(review ?? { outcome: 'pass' }, digest, [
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

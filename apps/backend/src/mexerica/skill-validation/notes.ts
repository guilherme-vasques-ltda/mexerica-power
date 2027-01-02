// What the person reads before a skill comes in: each thing the check found, and where it is.
import { inspectText } from './scan'

import type { Finding } from './finding'
import type { SkillReadinessWarning } from './readiness'
import type { ScanFailure, SkillScan } from './scan'

export type NoteCode = ScanFailure['reason'] | SkillReadinessWarning['code']
export type SkillNote = {
  code: NoteCode
  path: string
  /** First line of it, and what it says; absent when it is not in one place. */
  line?: number
  text?: string
}

/** Findings about what a skill does to the person. The others are about how it is written. */
const ABOUT_SAFETY: ReadonlySet<NoteCode> = new Set<NoteCode>([
  'overrides_instructions',
  'hides_from_user',
  'skips_approval',
  'remote_instructions',
  'runs_remote_code',
  'encoded_code',
  'sends_credentials',
  'erases_files',
  'stays_active',
  'invisible_characters',
  'lookalike_link',
  'restricted_licence',
])

/** Reasons whose place can be quoted. A secret is never repeated, and an image has no lines. */
export const QUOTED: ReadonlySet<NoteCode> = new Set<NoteCode>([
  ...ABOUT_SAFETY,
  'credential_transfer',
  'hidden_instruction',
  'permission_override',
  'remote_execution',
])
const MAX_TEXT = 400
const LOCATE_MS = 150

const codeOf = (finding: Finding) => (finding.level === 'warn' ? finding.code : finding.reason)

/** The fewest lines that still give the finding, from `start` up to `end`; null when there is none. */
export function locate(
  path: string,
  lines: readonly string[],
  code: NoteCode,
  checkTime: () => void,
) {
  const gives = (from: number, to: number) =>
    inspectText(path, lines.slice(from, to).join('\n'), checkTime).some(
      (finding) => codeOf(finding) === code,
    )
  let end = lines.length

  if (!gives(0, end)) return null
  for (let low = 1; low < end;) {
    const middle = (low + end) >> 1

    if (gives(0, middle)) end = middle
    else low = middle + 1
  }
  let start = 0

  for (let high = end - 1; start < high;) {
    const middle = (start + high + 1) >> 1

    if (gives(middle, end)) start = middle
    else high = middle - 1
  }

  return { start, end }
}

/** The reason of a refusal comes first. */
export function skillNotes(files: ReadonlyMap<string, Uint8Array>, scan: SkillScan): SkillNote[] {
  const deadline = performance.now() + LOCATE_MS
  const checkTime = () => {
    if (performance.now() > deadline) throw new Error('Out of time')
  }
  const found: SkillNote[] = []

  if (scan.outcome !== 'pass' && scan.path) found.push({ code: scan.reason, path: scan.path })
  for (const { code, path } of scan.warnings) {
    // Said already by the reason of the refusal.
    if (code === 'runs_remote_code' && found[0]?.code === 'remote_execution') continue
    if (path && ABOUT_SAFETY.has(code)) found.push({ code, path })
  }

  return found.map((note) => {
    if (!QUOTED.has(note.code)) return note
    try {
      const lines = new TextDecoder().decode(files.get(note.path)).split(/\r?\n/u)
      const found = locate(note.path, lines, note.code, checkTime)

      if (!found) return note
      const text = lines.slice(found.start, found.end).join('\n').trim().slice(0, MAX_TEXT)

      return { ...note, line: found.start + 1, text }
    } catch {
      return note
    }
  })
}

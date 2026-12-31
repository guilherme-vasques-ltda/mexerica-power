// Builds a short, bounded pre-meeting brief from the user's own past meeting notes.
// Enforces hard caps so context cost stays predictable and never dumps old transcripts.
import { normalize } from '@/mexerica/notebooks/terms'

export const MAX_PAST_NOTES = 8
export const MAX_SOURCE_LENGTH = 6_000
export const MAX_BRIEF_BULLETS = 3
export const MAX_BULLET_LENGTH = 180

export type PastMeetingNote = {
  id: string
  title: string
  body: string
  updatedAt: string
}

export type PreMeetingPrep = {
  bullets: string[]
}

/**
 * A saved meeting note is plain text: a metadata line, then sections that each open with a
 * heading line in the app's language (summary or transcript excerpt first). A note typed by
 * hand has no such shape, so its first meaningful line is used.
 */
function summaryLines(body: string): string[] {
  const paragraphs = body
    .split(/\n\s*\n/)
    .map((block) =>
      block
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean),
    )
    .filter((block) => block.length > 0)
  const firstSection = paragraphs[1]

  if (paragraphs.length > 1 && firstSection && firstSection.length > 1) {
    return firstSection.slice(1)
  }

  return paragraphs.flat()
}

function extractSummaryBullet(note: PastMeetingNote): string | null {
  const datePart = note.updatedAt.slice(0, 10)

  for (const line of summaryLines(note.body)) {
    if (/^#+\s/.test(line)) continue
    const cleaned = line.replace(/^[-*•]\s*(\[[ xX]\]\s*)?/, '').trim()

    if (cleaned.length < 8) continue
    const title = note.title.slice(0, 100)
    const prefix = datePart ? `${title} (${datePart}): ` : `${title}: `
    const remaining = MAX_BULLET_LENGTH - prefix.length
    const snippet =
      cleaned.length > remaining ? `${cleaned.slice(0, remaining - 1).trimEnd()}…` : cleaned

    return `${prefix}${snippet}`
  }

  return null
}

function collectBoundedBullets(notes: readonly PastMeetingNote[]): PreMeetingPrep {
  let usedChars = 0
  const bullets: string[] = []

  for (const note of notes) {
    if (bullets.length >= MAX_BRIEF_BULLETS) break
    const remainingChars = MAX_SOURCE_LENGTH - usedChars

    if (remainingChars <= 0) break
    const slice = note.body.slice(0, remainingChars)

    usedChars += slice.length
    const bullet = extractSummaryBullet({ ...note, body: slice })

    if (!bullet) continue
    bullets.push(bullet)
  }

  return { bullets }
}

const generic = new Set(
  'a o da do de das dos com sobre e reuniao semanal diaria diario ata pauta notas resumo meeting weekly daily sync call notes summary'.split(
    ' ',
  ),
)

// Keep names, numbers and qualifiers together. A shared word like "campanha"
// does not make a note for "Campanha Norte" relevant to "Campanha Sul".
function subject(title: string) {
  const words = (normalize(title).match(/[\p{L}\p{N}]+/gu) ?? []).filter(
    (word) => !generic.has(word),
  )

  return words.some((word) => /\p{L}/u.test(word)) ? words.join(' ') : ''
}

export function buildRecentMeetingNotesRecap(
  pastNotes: readonly PastMeetingNote[],
  meetingTitle: string,
): PreMeetingPrep {
  const topic = subject(meetingTitle)

  if (!topic) return { bullets: [] }
  const sorted = [...pastNotes].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  const capped = sorted.slice(0, MAX_PAST_NOTES)

  return collectBoundedBullets(capped.filter((note) => subject(note.title) === topic))
}

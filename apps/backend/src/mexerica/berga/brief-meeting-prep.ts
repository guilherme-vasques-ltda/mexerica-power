// Builds a short, bounded pre-meeting brief from the user's own past meeting notes.
// Enforces hard caps so context cost stays predictable and never dumps old transcripts.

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
    const prefix = datePart ? `${note.title} (${datePart}): ` : `${note.title}: `
    const remaining = Math.max(20, MAX_BULLET_LENGTH - prefix.length)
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

/**
 * Fallback recap when a calendar alert has no event title or participants yet:
 * returns up to `MAX_BRIEF_BULLETS` concise lines from the newest saved meeting notes.
 */
export function buildRecentMeetingNotesRecap(
  pastNotes: readonly PastMeetingNote[],
): PreMeetingPrep {
  const sorted = [...pastNotes].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  const capped = sorted.slice(0, MAX_PAST_NOTES)

  return collectBoundedBullets(capped)
}

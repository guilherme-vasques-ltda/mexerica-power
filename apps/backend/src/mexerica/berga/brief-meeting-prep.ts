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

export type UpcomingMeetingRef = {
  title: string
  participants?: readonly string[]
}

export type PreMeetingPrep = {
  bullets: string[]
  sourceNoteIds: string[]
  truncated: boolean
}

const STOPWORDS = new Set([
  'a',
  'as',
  'o',
  'os',
  'de',
  'do',
  'da',
  'dos',
  'das',
  'e',
  'em',
  'para',
  'com',
  'por',
  'the',
  'and',
  'for',
  'with',
  'call',
  'sync',
  'meeting',
  'reuniao',
  'alinhamento',
])

const fold = (value: string) => value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')

const wordTokens = (value: string) =>
  fold(value)
    .split(/[^a-z0-9@._-]+/u)
    .filter(Boolean)

const wordSet = (value: string) => new Set(wordTokens(value))

const titleTokens = (value: string) =>
  wordTokens(value).filter((token) => token.length >= 3 && !STOPWORDS.has(token))

function hasWholePhrase(haystackWords: string[], phrase: string): boolean {
  const target = wordTokens(phrase)

  if (target.length === 0 || target.join('').length < 2) return false
  if (target.length === 1) return haystackWords.includes(target[0]!)
  for (let i = 0; i <= haystackWords.length - target.length; i += 1) {
    if (target.every((word, offset) => haystackWords[i + offset] === word)) return true
  }

  return false
}

function scoreNote(note: PastMeetingNote, meeting: UpcomingMeetingRef): number {
  const haystackText = `${note.title}\n${note.body.slice(0, 2_000)}`
  const haystackWords = wordTokens(haystackText)
  const haystackSet = new Set(haystackWords)
  const noteTitleSet = wordSet(note.title)
  let score = 0

  for (const participant of meeting.participants ?? []) {
    if (hasWholePhrase(haystackWords, participant)) score += 3
  }
  for (const token of titleTokens(meeting.title)) {
    if (noteTitleSet.has(token)) score += 2
    else if (haystackSet.has(token)) score += 1
  }

  return score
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

function collectBoundedBullets(
  notes: readonly PastMeetingNote[],
  initialTruncated: boolean,
): PreMeetingPrep {
  let usedChars = 0
  let truncated = initialTruncated
  const bullets: string[] = []
  const sourceNoteIds: string[] = []

  for (const note of notes) {
    if (bullets.length >= MAX_BRIEF_BULLETS) {
      truncated = true
      break
    }
    const remainingChars = MAX_SOURCE_LENGTH - usedChars

    if (remainingChars <= 0) {
      truncated = true
      break
    }
    const slice = note.body.slice(0, remainingChars)

    if (slice.length < note.body.length) truncated = true
    usedChars += slice.length
    const bullet = extractSummaryBullet({ ...note, body: slice })

    if (!bullet) continue
    bullets.push(bullet)
    sourceNoteIds.push(note.id)
  }

  return { bullets, sourceNoteIds, truncated }
}

/**
 * Selects the most relevant recent meeting notes for an upcoming meeting and produces
 * up to `MAX_BRIEF_BULLETS` concise bullets within strict note and character budgets.
 * Matches participants and title tokens by whole words so "Ana" never matches "analysis".
 */
export function buildPreMeetingPrep(
  meeting: UpcomingMeetingRef,
  pastNotes: readonly PastMeetingNote[],
): PreMeetingPrep {
  const matched = pastNotes
    .map((note) => ({ note, score: scoreNote(note, meeting) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || b.note.updatedAt.localeCompare(a.note.updatedAt))
  const capped = matched.slice(0, MAX_PAST_NOTES).map((entry) => entry.note)

  return collectBoundedBullets(capped, matched.length > MAX_PAST_NOTES)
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

  return collectBoundedBullets(capped, sorted.length > MAX_PAST_NOTES)
}

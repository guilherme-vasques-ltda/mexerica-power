/** Built-in category key for meeting notes and transcripts saved in Personal Notes. */
export const MEETINGS_CATEGORY = 'meetings'

/** Matches backend Personal Notes MAX_BODY limit so every generated note fits cleanly. */
export const MAX_MEETING_NOTE_BODY = 100_000

export type MeetingTranscriptLine = {
  speaker: string
  text: string
  /** Offset in milliseconds from the beginning of the recording. */
  offsetMs?: number
}

export type MeetingNoteInput = {
  title: string
  startedAt: Date | string
  /** The start as the app writes dates; a plain `YYYY-MM-DD HH:mm` when left out. */
  dateLabel?: string
  durationMs: number
  source?: 'local' | 'bot'
  /** Writes a consent audit marker in the header when participants were confirmed notified. */
  consentConfirmed?: boolean
  participants?: readonly string[]
  /** Real summary points (when summarized). */
  summaryBullets?: readonly string[]
  /** Plain transcript excerpt when no AI summary was generated yet. */
  transcriptExcerpt?: string
  /** What the meeting settled and what comes next, one per entry; an entry may hold its quote below. */
  decisions?: readonly string[]
  actionItems?: readonly string[]
  transcript: readonly MeetingTranscriptLine[]
  /** Words written into the note, in the app's language; English when left out. */
  labels?: Partial<MeetingNoteLabels>
}

export type MeetingNoteLabels = {
  localSource: string
  botSource: string
  consent: string
  duration: string
  participants: string
  summary: string
  excerpt: string
  decisions: string
  actionItems: string
  transcript: string
  truncated: string
  speaker: string
}

export const DEFAULT_MEETING_NOTE_LABELS: MeetingNoteLabels = {
  localSource: 'Local recording (no bot)',
  botSource: 'Bot in call',
  consent: 'Consent confirmed',
  duration: 'Duration',
  participants: 'Participants',
  summary: 'Summary',
  excerpt: 'Transcript excerpt',
  decisions: 'Decisions',
  actionItems: 'Action items',
  transcript: 'Transcript',
  truncated: 'Transcript truncated to fit note size limit',
  speaker: 'Speaker',
}

export type BuiltMeetingNote = {
  title: string
  category: typeof MEETINGS_CATEGORY
  body: string
  truncated: boolean
}

function formatLocalDateTime(date: Date): string {
  const year = String(date.getFullYear())
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  const hours = String(date.getHours()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')

  return `${year}-${month}-${day} ${hours}:${minutes}`
}

export function formatMeetingDuration(durationMs: number): string {
  const safeMs = Number.isFinite(durationMs) && durationMs > 0 ? durationMs : 0
  const totalMinutes = Math.max(1, Math.round(safeMs / 60_000))

  if (safeMs === 0) return '0 min'
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60

  if (hours === 0) return `${String(totalMinutes)} min`

  return `${String(hours)}h ${String(minutes).padStart(2, '0')} min`
}

export function formatTranscriptOffset(offsetMs?: number): string {
  if (typeof offsetMs !== 'number' || !Number.isFinite(offsetMs) || offsetMs < 0) return ''
  const totalSeconds = Math.floor(offsetMs / 1_000)
  const hours = Math.floor(totalSeconds / 3_600)
  const minutes = Math.floor((totalSeconds % 3_600) / 60)
  const seconds = totalSeconds % 60
  const mm = String(minutes).padStart(2, '0')
  const ss = String(seconds).padStart(2, '0')

  return hours > 0 ? `[${String(hours).padStart(2, '0')}:${mm}:${ss}]` : `[${mm}:${ss}]`
}

function readDigitsBack(
  text: string,
  endExclusive: number,
): { value: number; start: number } | null {
  let start = endExclusive

  while (start > 0 && text.charCodeAt(start - 1) >= 48 && text.charCodeAt(start - 1) <= 57) {
    start -= 1
  }
  if (start === endExclusive || endExclusive - start > 5) return null

  return { value: Number(text.slice(start, endExclusive)), start }
}

/**
 * Extracts meeting duration in minutes from a saved meeting note header/preview.
 * Uses a linear scan instead of backtracking regex so uncontrolled input cannot stall.
 */
export function parseMeetingDurationMinutes(text: string): number | null {
  const lower = text.toLowerCase()
  let searchFrom = 0

  while (searchFrom < lower.length) {
    const minIndex = lower.indexOf('min', searchFrom)

    if (minIndex < 0) return null
    let end = minIndex

    while (end > 0 && lower.charCodeAt(end - 1) <= 32) end -= 1
    const minutes = readDigitsBack(lower, end)

    if (minutes !== null) {
      let hPos = minutes.start

      while (hPos > 0 && lower.charCodeAt(hPos - 1) <= 32) hPos -= 1
      if (hPos > 0 && lower[hPos - 1] === 'h') {
        const hours = readDigitsBack(lower, hPos - 1)

        if (hours !== null) return hours.value * 60 + minutes.value
      }

      return minutes.value
    }
    searchFrom = minIndex + 3
  }

  return null
}

export type MeetingCardPreview = {
  duration: string
  participants: string[]
  excerpt: string
}

const isWordChar = (char: string) => !/\s/u.test(char)
const isTrailingGap = (char: string) => /[\s,;:]/u.test(char)

/** The text without the run of characters matching `drop` at its end. */
function trimTrailing(text: string, drop: (char: string) => boolean): string {
  let end = text.length

  while (end > 0 && drop(text[end - 1] ?? '')) end--

  return text.slice(0, end)
}

/**
 * The parts of a saved meeting note a card shows: duration, who took part and the first
 * section's text without its heading. Where and how it was recorded stays in the note itself.
 * Null when the text does not open with a meeting header, such as a note typed by hand.
 */
export function readMeetingPreview(preview: string, cut = false): MeetingCardPreview | null {
  const [header = '', first = ''] = preview.split(/\n\s*\n/)
  const parts = header
    .split('\n')
    .flatMap((line) => line.split(' · '))
    .map((part) => part.trim())
  const value = (part: string) => (part.includes(': ') ? part.slice(part.indexOf(': ') + 2) : part)
  const at = parts.findIndex(
    (part) => value(part).length <= 12 && parseMeetingDurationMinutes(value(part)) !== null,
  )

  if (at < 0) return null
  const named = parts.find((part, index) => index !== at && part.includes(': '))
  const participants = named
    ? named
        .slice(named.indexOf(': ') + 2)
        .split(',')
        .map((name) => name.trim())
        .filter(Boolean)
    : []
  const lines = first
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  const text = lines.length > 1 ? lines.slice(1) : lines

  const excerpt = text.map((line) => line.replace(/^[-*•]\s*/, '')).join(' · ')
  const whole = !cut || preview.indexOf(first) + first.length < preview.length

  return {
    duration: value(parts[at] ?? ''),
    participants,
    excerpt:
      whole || !excerpt.includes(' ')
        ? excerpt
        : `${trimTrailing(trimTrailing(excerpt, isWordChar), isTrailingGap)}…`,
  }
}

/** The text under one heading of a note, up to the next blank line or, with `rest`, to the end. */
export function meetingSection(body: string, heading: string, rest = false): string | null {
  const whole = `\n\n${body}`
  const mark = `\n\n${heading}\n`
  const at = whole.indexOf(mark)

  if (at < 0) return null
  const text = whole.slice(at + mark.length)
  const end = rest ? -1 : text.indexOf('\n\n')

  return (end < 0 ? text : text.slice(0, end)).trim()
}

/** The next steps a note lists, each with the words that prove it when they are still there. */
export function readMeetingSteps(body: string, heading: string): { text: string; quote: string }[] {
  return `\n${meetingSection(body, heading) ?? ''}`
    .split(/\n[-*•] /u)
    .slice(1)
    .map((entry) => {
      const [text = '', ...below] = entry.split('\n').map((line) => line.trim())

      return { text, quote: below.filter(Boolean).join(' ') }
    })
    .filter(({ text }) => text)
}

type SummaryParts = Pick<MeetingNoteInput, 'summaryBullets' | 'decisions' | 'actionItems'>

/** The summary, decisions and next steps as note text; a part with nothing in it is left out. */
export function meetingSummarySections(
  parts: SummaryParts,
  words: Pick<MeetingNoteLabels, 'summary' | 'decisions' | 'actionItems'>,
): string[] {
  const section = (heading: string, items: readonly string[] = []) => {
    const lines = items.map((item) => item.trim()).filter(Boolean)

    return lines.length > 0 ? [`${heading}\n${lines.map((item) => `- ${item}`).join('\n')}`] : []
  }

  return [
    ...section(words.summary, parts.summaryBullets),
    ...section(words.decisions, parts.decisions),
    ...section(words.actionItems, parts.actionItems),
  ]
}

/**
 * Puts the summary into a note the person already changed: below the meeting's header, or on top
 * when the header is gone. Null when it does not fit; nothing the person wrote is ever cut.
 */
export function addMeetingSummary(body: string, sections: readonly string[]): string | null {
  const text = sections.join('\n\n')
  const at = readMeetingPreview(body) ? /\n\s*\n/u.exec(body)?.index : 0
  const next =
    at === undefined
      ? `${body.trimEnd()}\n\n${text}`
      : at === 0
        ? [text, body].filter(Boolean).join('\n\n')
        : `${body.slice(0, at)}\n\n${text}${body.slice(at)}`

  return next.length <= MAX_MEETING_NOTE_BODY ? next : null
}

/**
 * Formats a completed meeting as a Personal Note under the built-in `meetings` category.
 * Uses local time in the header and always keeps metadata, summary/excerpt, and consent
 * intact even when a very long transcript has to be trimmed to fit `MAX_MEETING_NOTE_BODY`.
 */
export function buildMeetingNote(input: MeetingNoteInput): BuiltMeetingNote {
  const words = { ...DEFAULT_MEETING_NOTE_LABELS, ...input.labels }
  const title = input.title.trim().slice(0, 200) || 'Meeting'
  const started = input.startedAt instanceof Date ? input.startedAt : new Date(input.startedAt)
  const dateLabel =
    input.dateLabel?.trim() ||
    (Number.isFinite(started.getTime()) ? formatLocalDateTime(started) : '')
  const sourceLabel = input.source === 'bot' ? words.botSource : words.localSource
  const participants = (input.participants ?? [])
    .map((name) => name.trim())
    .filter(Boolean)
    .slice(0, 50)
  const headerLines = [
    dateLabel,
    `${words.duration}: ${formatMeetingDuration(input.durationMs)}`,
    ...(participants.length > 0 ? [`${words.participants}: ${participants.join(', ')}`] : []),
    [sourceLabel, ...(input.consentConfirmed ? [words.consent] : [])].join(' · '),
  ].filter(Boolean)

  const sections: string[] = [headerLines.join('\n')]
  const summary = meetingSummarySections(input, words)
  const excerpt = input.transcriptExcerpt?.trim()

  if (summary.length === 0 && excerpt) sections.push(`${words.excerpt}\n${excerpt}`)
  sections.push(...summary)

  const head = sections.join('\n\n')
  const transcriptLines = input.transcript
    .map((line) => {
      const text = line.text.trim()

      if (!text) return ''
      const stamp = formatTranscriptOffset(line.offsetMs)
      const speaker = line.speaker.trim() || words.speaker

      return stamp ? `${stamp} ${speaker}: ${text}` : `${speaker}: ${text}`
    })
    .filter(Boolean)

  if (transcriptLines.length === 0) {
    return {
      title,
      category: MEETINGS_CATEGORY,
      body: head.slice(0, MAX_MEETING_NOTE_BODY),
      truncated: head.length > MAX_MEETING_NOTE_BODY,
    }
  }

  const transcriptHeader = `\n\n${words.transcript}\n`
  const truncationNotice = `\n\n[${words.truncated}]`
  const fullTranscript = transcriptLines.join('\n')
  const fullBody = `${head}${transcriptHeader}${fullTranscript}`

  if (fullBody.length <= MAX_MEETING_NOTE_BODY) {
    return { title, category: MEETINGS_CATEGORY, body: fullBody, truncated: false }
  }

  const remaining = Math.max(
    0,
    MAX_MEETING_NOTE_BODY - head.length - transcriptHeader.length - truncationNotice.length,
  )
  const trimmedTranscript = fullTranscript.slice(0, remaining).trimEnd()

  return {
    title,
    category: MEETINGS_CATEGORY,
    body: `${head}${transcriptHeader}${trimmedTranscript}${truncationNotice}`.slice(
      0,
      MAX_MEETING_NOTE_BODY,
    ),
    truncated: true,
  }
}

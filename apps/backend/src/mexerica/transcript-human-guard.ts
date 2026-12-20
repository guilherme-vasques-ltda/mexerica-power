// Deterministic human-attribution guard (MEP-443) for meeting transcripts and minutes.

export type TranscriptSegmentLike = {
  speaker: string
  text: string
  kind: 'speech' | 'chat'
  recallTimestampMs: number
  isBotSpeaker?: boolean
}

export type UnconfirmedCommitment = {
  speaker: string
  text: string
  recallTimestampMs: number
  status: 'pending_human_confirmation'
}

/** Normalizes PT-BR and EN text for deterministic matching (strip diacritics, lowercase, single spaces). */
export function normalizeTranscriptText(text: string): string {
  return text
    .normalize('NFD')
    .replaceAll(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replaceAll(/\s+/g, ' ')
    .trim()
}

/** True when a transcript speaker matches the meeting bot itself (so its own ideas never become commitments). */
export function isBotTranscriptSpeaker(
  speaker: string,
  botName: string,
  aliases: readonly string[] = [],
): boolean {
  const normSpeaker = normalizeTranscriptText(speaker)

  if (!normSpeaker) return false
  const candidates = [botName, ...aliases]
    .map(normalizeTranscriptText)
    .filter((name) => name.length >= 2)

  return candidates.some((name) => normSpeaker === name || normSpeaker.startsWith(`${name} (`))
}

// PT-BR and EN commitment / action-item cues (normalized without accents).
const COMMITMENT_PATTERNS: readonly RegExp[] = [
  /\b(vou|vamos|fico de|fica comigo|pode deixar comigo|me comprometo|preciso|precisamos|temos que)\s+\w+/u,
  /\b(acao|proximo passo|tarefa|combinado|lembrar de|agendar|enviar|marcar|criar tarefa)\b/u,
  /\b(i will|i'll|we will|we'll|i can take|i'll handle|let me|action item|next step|follow up|please schedule|create a task|assign to)\b/u,
]

export function looksLikeCommitment(text: string): boolean {
  const normalized = normalizeTranscriptText(text)

  if (normalized.length < 8) return false

  return COMMITMENT_PATTERNS.some((pattern) => pattern.test(normalized))
}

/** Filters out segments spoken by the bot itself so bot suggestions cannot turn into ghost tasks. */
export function filterHumanSegments<T extends TranscriptSegmentLike>(
  segments: readonly T[],
  botName: string,
  aliases: readonly string[] = [],
): T[] {
  return segments.filter(
    (segment) =>
      !segment.isBotSpeaker && !isBotTranscriptSpeaker(segment.speaker, botName, aliases),
  )
}

/**
 * Extracts potential commitments from human participants only, always marked as
 * `pending_human_confirmation` (MEP-443: voice/name attribution in a call never proves consent).
 */
export function extractUnconfirmedCommitments(
  segments: readonly TranscriptSegmentLike[],
  botName: string,
  aliases: readonly string[] = [],
): UnconfirmedCommitment[] {
  const human = filterHumanSegments(segments, botName, aliases)
  const items: UnconfirmedCommitment[] = []

  for (const segment of human) {
    if (!looksLikeCommitment(segment.text)) continue
    items.push({
      speaker: segment.speaker || 'Participant',
      text: segment.text.trim(),
      recallTimestampMs: segment.recallTimestampMs,
      status: 'pending_human_confirmation',
    })
  }

  return items
}

function formatOffset(ms: number, baseMs: number): string {
  const totalSeconds = Math.max(0, Math.floor((ms - baseMs) / 1000))
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  const pad = (n: number) => String(n).padStart(2, '0')

  return hours > 0
    ? `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`
    : `${pad(minutes)}:${pad(seconds)}`
}

export function formatMeetingDriveMarkdown(input: {
  title: string
  platform: string
  startedAt: Date
  endedAt: Date
  botName: string
  segments: readonly TranscriptSegmentLike[]
}): string {
  const ordered = [...input.segments].sort((a, b) => a.recallTimestampMs - b.recallTimestampMs)
  const baseMs = ordered[0]?.recallTimestampMs ?? input.startedAt.getTime()
  const speakers = [
    ...new Set(
      filterHumanSegments(ordered, input.botName)
        .map((s) => s.speaker.trim())
        .filter(Boolean),
    ),
  ]
  const pending = extractUnconfirmedCommitments(ordered, input.botName)

  const lines: string[] = [
    `# ${input.title}`,
    '',
    `- **Data:** ${input.startedAt.toISOString()}`,
    `- **Encerramento:** ${input.endedAt.toISOString()}`,
    `- **Plataforma:** ${input.platform}`,
    `- **Participantes identificados:** ${speakers.length > 0 ? speakers.join(', ') : 'Nenhum locutor identificado'}`,
    '',
    '## Possiveis compromissos (aguardando confirmacao humana)',
    '',
  ]

  if (pending.length === 0) {
    lines.push('_Nenhum possivel compromisso detectado automaticamente._')
  } else {
    lines.push(
      '> Itens extraidos da fala humana sem confirmacao explicita — confirme antes de criar tarefas ou compromissos.',
      '',
    )
    for (const item of pending) {
      lines.push(
        `- [ ] **[${formatOffset(item.recallTimestampMs, baseMs)}] ${item.speaker}:** ${item.text}`,
      )
    }
  }

  lines.push('', '## Transcricao completa', '')
  if (ordered.length === 0) {
    lines.push('_Nenhuma fala ou mensagem de chat registrada._')
  } else {
    for (const segment of ordered) {
      const tag = segment.kind === 'chat' ? ' [chat]' : ''
      const who = segment.speaker || 'Participant'

      lines.push(
        `- **[${formatOffset(segment.recallTimestampMs, baseMs)}] ${who}${tag}:** ${segment.text}`,
      )
    }
  }

  return `${lines.join('\n')}\n`
}

export const MEETING_MINUTES_GUARD_INSTRUCTION = [
  'Produce concise structured meeting minutes (summary, decisions discussed, and possible action items).',
  'Safety rule (MEP-443): speaker diarization in a call does not prove task acceptance, and bot suggestions are never commitments.',
  'Never create external tasks, calendar events, or commitments automatically: list possible action items as pending human confirmation and ask the owner to confirm before acting.',
].join(' ')

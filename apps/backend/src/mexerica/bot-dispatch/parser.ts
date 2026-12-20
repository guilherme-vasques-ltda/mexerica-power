import { appLink } from '@/mexerica/app-link'

import {
  hasTopLevelDispatchMarker,
  MEXERICA_DISPATCH_MARKER,
  stripMarkdownCode,
} from './strip-code'

export {
  hasTopLevelDispatchMarker,
  MAX_PARSE_INPUT_CHARS,
  MEXERICA_DISPATCH_MARKER,
  MEXERICA_DISPATCH_MARKER_PREFIX,
  stripMarkdownCode,
} from './strip-code'

const BOT_HANDLE_PATTERN = /^[a-z0-9][a-z0-9._-]{0,48}$/
const MENTION_TRIGGER_PATTERN = /(?:^|[^\w@])@mexerica[ \t]+([^\s]+)/giu
const LABEL_PREFIX_PATTERN = /^bot:(.+)$/iu
const TRAILING_PUNCTUATION = new Set([',', ';', ':', '!', '?', ')', ']', '"', "'", '>'])
const EDGE_SEPARATORS = new Set(['-', '.', '_'])

export type BotDispatchTriggerKind = 'mention' | 'label'

export type BotDispatchTarget = {
  handle: string
  via: BotDispatchTriggerKind
}

export type BotCandidate = {
  sessionId: string
  title: string
  handle?: string
  slug?: string
}

export type BotResolution<T extends BotCandidate> =
  { status: 'matched'; bot: T } | { status: 'not_found' } | { status: 'ambiguous'; count: number }

export function isValidBotHandle(value: string): boolean {
  return BOT_HANDLE_PATTERN.test(value)
}

function trimEndChars(value: string, chars: ReadonlySet<string>): string {
  let end = value.length

  while (end > 0 && chars.has(value[end - 1] ?? '')) end -= 1

  return value.slice(0, end)
}

function trimEdgeChars(value: string, chars: ReadonlySet<string>): string {
  let start = 0
  let end = value.length

  while (start < end && chars.has(value[start] ?? '')) start += 1
  while (end > start && chars.has(value[end - 1] ?? '')) end -= 1

  return value.slice(start, end)
}

function cleanMentionToken(raw: string): string {
  const withoutPunctuation = trimEndChars(raw, TRAILING_PUNCTUATION)

  return trimEndChars(withoutPunctuation, new Set(['.'])).toLowerCase()
}

/** Extract unique valid `<handle>` targets from `@mexerica <handle>` mentions outside code. */
export function extractMentionHandles(text: string | null | undefined): string[] {
  if (!text) return []
  const cleaned = stripMarkdownCode(text)

  if (!/@mexerica/iu.test(cleaned)) return []
  const seen = new Set<string>()
  const handles: string[] = []

  for (const match of cleaned.matchAll(MENTION_TRIGGER_PATTERN)) {
    const raw = match[1]

    if (!raw) continue
    const handle = cleanMentionToken(raw)

    if (!BOT_HANDLE_PATTERN.test(handle) || seen.has(handle)) continue
    seen.add(handle)
    handles.push(handle)
  }

  return handles
}

/** Extract unique valid `<handle>` targets from labels matching `bot:<handle>`. */
export function extractLabelHandles(
  labels: readonly (string | null | undefined)[] | null | undefined,
): string[] {
  if (!labels?.length) return []
  const seen = new Set<string>()
  const handles: string[] = []

  for (const entry of labels) {
    if (!entry) continue
    const match = LABEL_PREFIX_PATTERN.exec(entry.trim())

    if (!match?.[1]) continue
    const handle = match[1].toLowerCase()

    if (!BOT_HANDLE_PATTERN.test(handle) || seen.has(handle)) continue
    seen.add(handle)
    handles.push(handle)
  }

  return handles
}

export function extractBotTargets(input: {
  texts?: readonly (string | null | undefined)[]
  labels?: readonly (string | null | undefined)[]
}): BotDispatchTarget[] {
  const seen = new Set<string>()
  const targets: BotDispatchTarget[] = []

  for (const text of input.texts ?? []) {
    for (const handle of extractMentionHandles(text)) {
      if (seen.has(handle)) continue
      seen.add(handle)
      targets.push({ handle, via: 'mention' })
    }
  }
  for (const handle of extractLabelHandles(input.labels)) {
    if (seen.has(handle)) continue
    seen.add(handle)
    targets.push({ handle, via: 'label' })
  }

  return targets
}

/** Normalize a Bot name or handle deterministically into a lowercase slug. */
export function slugifyBotHandle(value: string): string {
  const collapsed = value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/-{2,}/g, '-')

  return trimEdgeChars(collapsed, EDGE_SEPARATORS)
}

export function foldBotHandleSeparators(value: string): string {
  return trimEdgeChars(value.replace(/[._-]+/g, '-'), new Set(['-']))
}

function candidateHandlesOf(bot: BotCandidate): string[] {
  const rawValues = [bot.handle, bot.slug, bot.title].filter(
    (entry): entry is string => typeof entry === 'string' && entry.trim().length > 0,
  )
  const slugs = new Set<string>()

  for (const value of rawValues) {
    const slug = slugifyBotHandle(value)

    if (BOT_HANDLE_PATTERN.test(slug)) slugs.add(slug)
  }

  return [...slugs]
}

/** Resolve a handle to a single team Bot; refuse missing or ambiguous matches. */
export function resolveBotByHandle<T extends BotCandidate>(
  bots: readonly T[],
  handle: string,
): BotResolution<T> {
  const normalized = handle.toLowerCase()

  if (!BOT_HANDLE_PATTERN.test(normalized)) return { status: 'not_found' }

  const exact = bots.filter((bot) => candidateHandlesOf(bot).includes(normalized))

  if (exact.length === 1 && exact[0]) return { status: 'matched', bot: exact[0] }
  if (exact.length > 1) return { status: 'ambiguous', count: exact.length }

  const foldedTarget = foldBotHandleSeparators(normalized)
  const folded = bots.filter((bot) =>
    candidateHandlesOf(bot).some((slug) => foldBotHandleSeparators(slug) === foldedTarget),
  )

  if (folded.length === 1 && folded[0]) return { status: 'matched', bot: folded[0] }
  if (folded.length > 1) return { status: 'ambiguous', count: folded.length }

  return { status: 'not_found' }
}

/**
 * Only top-level occurrences of our hidden server marker signal an echo of our
 * own outbound comment; a human merely citing a `mexerica://thread/...` URL or
 * quoting our comment in a blockquote is NOT silenced.
 */
export function hasMexericaDispatchMarker(text: string | null | undefined): boolean {
  return hasTopLevelDispatchMarker(text)
}

export function isGithubBotSender(
  sender: { type?: string | null; login?: string | null } | null | undefined,
  appSlug?: string,
): boolean {
  const login = sender?.login?.trim()

  if (!login || sender?.type === 'Bot') return true
  const lower = login.toLowerCase()

  return lower.endsWith('[bot]') || Boolean(appSlug && lower === `${appSlug.toLowerCase()}[bot]`)
}

type LinearActorCheckInput = {
  actor?: { id?: string | null; type?: string | null; isBot?: boolean | null } | null
  botActor?: unknown
  user?: { id?: string | null; isMe?: boolean | null } | null
  userId?: string | null
  body?: string | null
  bindingAccountId?: string | null
}

function isAutomatedLinearActor(input: LinearActorCheckInput): boolean {
  if (input.botActor != null || input.user?.isMe === true || input.actor?.isBot === true) {
    return true
  }
  const actorType = input.actor?.type?.toLowerCase()

  return actorType !== 'user'
}

/** Fail closed unless the Linear event carries an explicit human user actor with a stable ID. */
export function isLinearBotOrLoop(input: LinearActorCheckInput): boolean {
  if (hasMexericaDispatchMarker(input.body) || isAutomatedLinearActor(input)) return true
  const actorId = input.actor?.id?.trim()

  return !actorId
}

function sanitizeCommentLabel(value: string): string {
  return value
    .replaceAll('-->', '')
    .replace(/[\r\n[\]*`<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
}

export function formatConfirmationMarker(deliveryTag?: string): string {
  const safeTag = deliveryTag?.replace(/[^a-z0-9_-]/gi, '').slice(0, 32)

  return safeTag ? `<!-- mexerica:bot-dispatch:${safeTag} -->` : MEXERICA_DISPATCH_MARKER
}

export function formatConfirmationComment(
  botTitle: string,
  sessionId: string,
  deliveryTag?: string,
): string {
  const label = sanitizeCommentLabel(botTitle) || 'Mexerica Bot'
  const link = appLink(`thread/${sessionId}`)

  return `${formatConfirmationMarker(deliveryTag)}\nMexerica acionou **${label}** nesta conversa. [Abrir no Mexerica](${link})`
}

import { fallbackOf, MAX_FALLBACK_LENGTH, parseBlock } from '@mexerica/chat-ui'

import { markdownToEmailHtml } from './to-channel-email'

import type { ChatUiBlock } from '@mexerica/chat-ui'

export type ChannelTarget =
  | 'slack'
  | 'lark'
  | 'email'
  | 'whatsapp'
  | 'telegram'
  | 'discord'
  | 'line'
  | 'notification'
  | 'channel'

export type ChannelConvertOptions = {
  language?: string | null
  maxBlockChars?: number
}

export const SHORT_CHANNEL_MAX_CHARS = 1_000

const SHORT_CHANNELS = new Set<ChannelTarget>(['whatsapp', 'telegram', 'discord', 'line'])

const CLOSED_FENCE =
  /^([ \t]*)(`{3,}|~{3,})mexerica-ui[ \t]*\r?\n([\s\S]*?)(?:\r?\n)?\1\2[ \t]*$/gmu
const UNCLOSED_FENCE = /^([ \t]*)(`{3,}|~{3,})mexerica-ui[ \t]*\r?\n([\s\S]*)$/gmu

const VIEW_IN_APP_COPY: Record<string, string> = {
  pt: 'ver no app',
  en: 'view in app',
  es: 'ver en la app',
  fr: 'voir dans l’app',
  id: 'lihat di aplikasi',
  ja: 'アプリで表示',
  ko: '앱에서 보기',
  th: 'ดูในแอป',
  'zh-cn': '在应用中查看',
  'zh-tw': '在應用程式中查看',
}

const DEFAULT_UNAVAILABLE = 'Bloco visual indisponível neste canal (ver no app).'

const UNAVAILABLE_COPY: Record<string, string> = {
  pt: DEFAULT_UNAVAILABLE,
  en: 'Visual block unavailable in this channel (view in app).',
  es: 'Bloque visual no disponible en este canal (ver en la app).',
  fr: 'Bloc visuel indisponible sur ce canal (voir dans l’app).',
  id: 'Blok visual tidak tersedia di saluran ini (lihat di aplikasi).',
  ja: 'このチャネルではビジュアルブロックを表示できません（アプリで表示）。',
  ko: '이 채널에서는 시각 블록을 표시할 수 없습니다 (앱에서 보기).',
  th: 'ไม่สามารถแสดงบล็อกภาพในช่องทางนี้ได้ (ดูในแอป)',
  'zh-cn': '此渠道无法显示可视化块（在应用中查看）。',
  'zh-tw': '此管道無法顯示視覺化區塊（在應用程式中查看）。',
}

function langKey(language: string | null | undefined): string {
  const norm = (language ?? '').trim().toLowerCase()

  if (!norm) return 'pt'
  if (norm.startsWith('zh-tw') || norm.startsWith('zh-hant') || norm.startsWith('zh-hk'))
    return 'zh-tw'
  if (norm.startsWith('zh')) return 'zh-cn'
  const base = norm.split('-')[0] ?? 'pt'

  return Object.hasOwn(VIEW_IN_APP_COPY, base) ? base : 'pt'
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown
  } catch {
    return undefined
  }
}

export function isRenderUiToolName(name: string | null | undefined): boolean {
  return name === 'render_ui' || (typeof name === 'string' && name.endsWith('__render_ui'))
}

function partToolName(part: Record<string, unknown>): string | null {
  if (typeof part.toolName === 'string') return part.toolName
  if (typeof part.type === 'string' && part.type.startsWith('tool-')) return part.type.slice(5)

  return null
}

function ownFallback(value: unknown): string | null {
  const raw = record(value)?.fallback

  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()

  return trimmed ? trimmed.slice(0, MAX_FALLBACK_LENGTH) : null
}

function sanitizeFenceLeak(text: string): string {
  if (!text.toLowerCase().includes('mexerica-ui')) return text

  return text
    .split('\n')
    .map((line) => {
      const trimmed = line.trimStart()

      if (trimmed.startsWith('```') || trimmed.startsWith('~~~')) {
        const mark = trimmed[0] ?? '`'
        let run = 0

        while (trimmed[run] === mark) run += 1
        if (trimmed.slice(run).trim().toLowerCase() === 'mexerica-ui') {
          return line.slice(0, line.length - trimmed.length + run)
        }
      }

      return line
    })
    .join('\n')
}

function clampShortChannel(text: string, maxChars: number, language?: string | null): string {
  const chars = Array.from(text)

  if (chars.length <= maxChars) return text
  const suffix = `\n… (${VIEW_IN_APP_COPY[langKey(language)] ?? 'ver no app'})`
  const suffixLen = Array.from(suffix).length

  if (maxChars <= suffixLen) return Array.from(suffix).slice(0, Math.max(0, maxChars)).join('')
  const budget = maxChars - suffixLen
  let cut = chars.slice(0, budget).join('').trimEnd()
  const lastBreak = Math.max(cut.lastIndexOf('\n'), cut.lastIndexOf(' '))

  if (lastBreak > Math.floor(budget * 0.6)) cut = cut.slice(0, lastBreak).trimEnd()

  return `${cut}${suffix}`
}

function finalizeFallback(
  raw: string,
  target: ChannelTarget,
  options?: ChannelConvertOptions,
): string {
  const clean = sanitizeFenceLeak(raw).trim()

  if (!SHORT_CHANNELS.has(target) && options?.maxBlockChars === undefined) return clean
  const limit = options?.maxBlockChars ?? SHORT_CHANNEL_MAX_CHARS

  return clampShortChannel(clean, limit, options?.language)
}

/**
 * Converts one `render_ui` payload or parsed `mexerica-ui` object into readable
 * Markdown fallback for the target channel. Never emits raw JSON.
 */
export function uiBlockToText(
  value: unknown,
  target: ChannelTarget = 'channel',
  options?: ChannelConvertOptions,
): string {
  const parsed = parseBlock(value)

  if (parsed.ok) return finalizeFallback(fallbackOf(parsed.block), target, options)
  const fallback = ownFallback(value)

  if (fallback) return finalizeFallback(fallback, target, options)

  return finalizeFallback(
    UNAVAILABLE_COPY[langKey(options?.language)] ?? DEFAULT_UNAVAILABLE,
    target,
    options,
  )
}

/**
 * Replaces every `mexerica-ui` fence (closed or unclosed) in a text string with
 * its channel-appropriate fallback Markdown. Never leaves raw JSON or `mexerica-ui`.
 */
export function toChannelText(
  text: string,
  target: ChannelTarget,
  options?: ChannelConvertOptions,
): string {
  if (!text.includes('mexerica-ui')) return text
  const replacedClosed = text.replace(
    CLOSED_FENCE,
    (_whole, _indent: string, _f: string, body: string) =>
      uiBlockToText(parseJson(body), target, options),
  )
  const replacedAll = replacedClosed.replace(
    UNCLOSED_FENCE,
    (_whole, _indent: string, _f: string, body: string) =>
      uiBlockToText(parseJson(body), target, options),
  )

  return sanitizeFenceLeak(replacedAll)
}

/**
 * Extracts text from stored message parts (`text` + `render_ui` tool parts),
 * converting every block to readable text for the target channel.
 */
export function partsToChannelText(
  parts: readonly unknown[] | undefined,
  target: ChannelTarget,
  options?: ChannelConvertOptions,
): string {
  if (!parts || parts.length === 0) return ''
  const chunks: string[] = []

  for (const part of parts) {
    const row = record(part)

    if (!row) continue
    if (row.type === 'text' && typeof row.text === 'string') {
      const converted = toChannelText(row.text, target, options)

      if (converted) chunks.push(converted)
      continue
    }
    if (isRenderUiToolName(partToolName(row))) {
      const payload = row.output ?? row.input

      if (payload !== undefined && payload !== null) {
        chunks.push(uiBlockToText(payload, target, options))
      }
    }
  }

  return chunks.join('\n')
}

/** Converts text or message parts into plain text + simple safe HTML for e-mail. */
export function toChannelEmail(
  input: string | readonly unknown[],
  options?: ChannelConvertOptions,
): { text: string; html: string } {
  const text =
    typeof input === 'string'
      ? toChannelText(input, 'email', options)
      : partsToChannelText(input, 'email', options)

  return { text, html: markdownToEmailHtml(text) }
}

export type SlackBlockKitBlock =
  | { type: 'header'; text: { type: 'plain_text'; text: string } }
  | { type: 'section'; text: { type: 'mrkdwn'; text: string } }
  | { type: 'context'; elements: { type: 'mrkdwn'; text: string }[] }

/**
 * Isolated optional Slack Block Kit adapter for Phase 1 catalog blocks.
 * Returns null for invalid or unsupported payloads so callers fall back cleanly to mrkdwn text.
 */
export function toSlackBlockKit(value: unknown): SlackBlockKitBlock[] | null {
  const parsed = parseBlock(value)

  if (!parsed.ok) return null

  return blockToSlackKit(parsed.block)
}

function blockToSlackKit(block: ChatUiBlock): SlackBlockKitBlock[] {
  const mrkdwn = fallbackOf(block)

  if (block.type === 'info-card') {
    const blocks: SlackBlockKitBlock[] = [
      { type: 'header', text: { type: 'plain_text', text: block.props.title.slice(0, 150) } },
      { type: 'section', text: { type: 'mrkdwn', text: mrkdwn.slice(0, 3000) } },
    ]

    if (block.props.source) {
      blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: block.props.source }] })
    }

    return blocks
  }

  return [{ type: 'section', text: { type: 'mrkdwn', text: mrkdwn.slice(0, 3000) } }]
}

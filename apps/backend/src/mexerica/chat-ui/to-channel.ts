import { CATALOG_IDS } from '@mexerica/chat-ui'

import { normalizeLanguage } from '@/mexerica/error-copy'

import type { SupportedLanguage } from '@/mexerica/error-copy'

import { renderUiBlock } from './render-ui-tool'
import {
  FENCE,
  isEvidenceCheck,
  isRenderUi,
  ownFallback,
  parseJson,
  record,
  toolName,
} from './stored-ui-blocks'

/** A block's text in a chat app (WhatsApp, Telegram, Discord, LINE, Slack): short, with a pointer to the full block. */
export const CHANNEL_BLOCK_MAX_CHARS = 1_000
const SEE_IN_APP: Record<SupportedLanguage, string> = {
  en: '… (open the app to see all of it)',
  'pt-BR': '… (abra o app para ver tudo)',
  'pt-PT': '… (abre a app para ver tudo)',
  es: '… (abre la app para verlo todo)',
  'es-AR': '… (abrí la app para ver todo)',
  fr: '… (ouvrez l’app pour tout voir)',
  it: '… (apri l’app per vedere tutto)',
  de: '… (öffne die App, um alles zu sehen)',
  pl: '… (otwórz aplikację, aby zobaczyć wszystko)',
  ru: '… (открой приложение, чтобы увидеть всё)',
  uk: '… (відкрий застосунок, щоб побачити все)',
  hi: '… (सब कुछ देखने के लिए ऐप खोलें)',
  bn: '… (সবকিছু দেখতে অ্যাপটি খুলুন)',
  ur: '… (سب کچھ دیکھنے کے لیے ایپ کھولیں)',
  gn: '… (eipe’a app ehecha hag̃ua opaite)',
  id: '… (buka aplikasinya untuk melihat semuanya)',
  ja: '…（すべてはアプリで確認できます）',
  ko: '… (전체 내용은 앱에서 확인하세요)',
  th: '… (เปิดแอปเพื่อดูทั้งหมด)',
  'zh-Hans': '…（在应用中查看全部内容）',
  'zh-Hant': '…（在應用程式中查看全部內容）',
}

/** The pointer to the app in the person's language; Mexerica speaks pt-BR when none is known. */
export const seeInApp = (language?: string | null): string =>
  SEE_IN_APP[normalizeLanguage(language) ?? 'pt-BR']
const OPEN_FENCE = /(^|\n)(`{3,}|~{3,})mexerica-ui[ \t]*(\r?\n[\s\S]*)?$/u

function shorten(text: string, max: number, language?: string | null): string {
  if (text.length <= max) return text
  const more = seeInApp(language)
  const cut = text.slice(0, max - more.length)
  const lastBreak = Math.max(cut.lastIndexOf('\n'), cut.lastIndexOf(' '))

  return `${(lastBreak > cut.length / 2 ? cut.slice(0, lastBreak) : cut).trimEnd()}${more}`
}

/**
 * A block as text where no block is drawn (MEP-1096): the catalog's Markdown for a valid block,
 * else the Bot's own fallback, else nothing. Never the block's JSON.
 */
export function blockText(
  value: unknown,
  max?: number,
  language?: string | null,
  fromFence = false,
): string {
  if (fromFence && isEvidenceCheck(value)) return ''
  const valid = renderUiBlock(value, CATALOG_IDS)
  const fallback = isEvidenceCheck(value) ? null : ownFallback(value)
  const text = (valid.ok ? valid.block.fallback : fallback) ?? ''

  return max === undefined ? text.trim() : shorten(text.trim(), max, language)
}

/**
 * A Bot's text for a destination that draws no blocks: each `mexerica-ui` fence becomes its text,
 * and a fence still being written is left out until it closes.
 */
export function blocksToText(text: string, max?: number, language?: string | null): string {
  if (!text.includes('mexerica-ui')) return text

  return text
    .replace(FENCE, (_whole, _fence: string, body: string) =>
      blockText(parseJson(body), max, language, true),
    )
    .replace(OPEN_FENCE, '$1')
    .replace(/\n{3,}/gu, '\n\n')
}

/** A `render_ui` tool part's text for such a destination; null for any other part. */
export function uiPartText(part: unknown, max?: number, language?: string | null): string | null {
  const row = record(part)

  if (!row || !isRenderUi(toolName(row))) return null
  const { label: _label, ...output } = record(row.output) ?? {}

  return blockText(output, max, language)
}

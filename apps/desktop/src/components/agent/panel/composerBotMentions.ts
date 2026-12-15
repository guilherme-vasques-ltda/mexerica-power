// A channel Bot's chip in the composer (MEP-792): it sends as its `@Name` text, and also as an
// occurrence that either wakes the Bot or only cites it as context. The mode lives on the chip,
// so each `@Name` in a message has its own, and it survives drafts and failed sends.
import { t } from '../../../i18n'

import type { BotMentionMode, ChannelBotMention } from '../../../api/mention-types'

export const BOT_MENTION_ATTR = 'data-mention-bot-id'
export const BOT_MENTION_MODE_ATTR = 'data-mention-bot-mode'
export const BOT_MENTION_NAME_ATTR = 'data-mention-bot-name'

const CHIP_CLASS: Record<BotMentionMode, string> = {
  wake: 'rounded px-0.5 font-medium text-primary bg-state-selected cursor-pointer',
  reference:
    'inline-flex items-baseline gap-0.5 rounded px-0.5 font-medium text-secondary bg-surface-sunken cursor-pointer',
}
const QUOTE_ICON =
  'M16 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2zM5 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z'

export const isBotMentionMode = (value: unknown): value is BotMentionMode =>
  value === 'wake' || value === 'reference'

/** The name a chip shows for a Bot: its title, or its id while it has none, as the server reads it. */
export const botMentionName = (bot: { sessionId: string; title?: string }) =>
  bot.title?.trim() || bot.sessionId

/** A small quote mark, so a cited Bot does not rely on color alone. Not text: it never sends. */
function quoteIcon(): SVGElement {
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')

  icon.setAttribute('viewBox', '0 0 24 24')
  icon.setAttribute('width', '10')
  icon.setAttribute('height', '10')
  icon.setAttribute('fill', 'currentColor')
  icon.setAttribute('aria-hidden', 'true')
  path.setAttribute('d', QUOTE_ICON)
  icon.append(path)

  return icon
}

/** Shows a chip's mode: its look, its icon, what it reads as and the attribute it sends by. */
export function setBotMentionMode(chip: HTMLElement, mode: BotMentionMode): void {
  const name = chip.getAttribute(BOT_MENTION_NAME_ATTR) ?? ''

  chip.setAttribute(BOT_MENTION_MODE_ATTR, mode)
  chip.className = CHIP_CLASS[mode]
  chip.setAttribute(
    'aria-label',
    mode === 'wake' ? t('Wake {name}', { name }) : t('Mention {name} as context only', { name }),
  )
  chip.querySelector('svg')?.remove()
  if (mode === 'reference') chip.prepend(quoteIcon())
}

/** A chip naming one of the chat's Bots, to wake it unless `mode` says it only cites it. */
export function botMentionChip(
  sessionId: string,
  displayName: string,
  mode: BotMentionMode = 'wake',
): HTMLElement {
  const chip = document.createElement('span')

  chip.contentEditable = 'false'
  chip.setAttribute(BOT_MENTION_ATTR, sessionId)
  chip.setAttribute(BOT_MENTION_NAME_ATTR, displayName)
  chip.setAttribute('role', 'button')
  chip.setAttribute('aria-haspopup', 'menu')
  chip.tabIndex = 0
  chip.append(document.createTextNode(`@${displayName}`))
  setBotMentionMode(chip, mode)

  return chip
}

/** The Bot chip `node` is, with what it names and how. */
export function botChipOf(
  node: Node | null,
): { id: string; displayName: string; mode: BotMentionMode } | null {
  if (!(node instanceof HTMLElement)) return null
  const id = node.getAttribute(BOT_MENTION_ATTR)
  const displayName = node.getAttribute(BOT_MENTION_NAME_ATTR)
  const mode = node.getAttribute(BOT_MENTION_MODE_ATTR)

  return id && displayName
    ? { id, displayName, mode: isBotMentionMode(mode) ? mode : 'wake' }
    : null
}

/** The Bot chip at or around `target`, inside `editor`. */
export function botChipAt(editor: HTMLElement, target: EventTarget | null): HTMLElement | null {
  const chip =
    target instanceof Element ? target.closest<HTMLElement>(`[${BOT_MENTION_ATTR}]`) : null

  return chip && editor.contains(chip) ? chip : null
}

/** Every Bot chip in the editor. */
export function botChipsIn(editor: HTMLElement | null): HTMLElement[] {
  return [...(editor?.querySelectorAll<HTMLElement>(`[${BOT_MENTION_ATTR}]`) ?? [])]
}

/**
 * The occurrences that hold in `text`: in order, not overlapping, each reading `@` and its
 * name where it says. Any other is dropped, as a draft or stored post may be stale.
 */
export function validBotMentions(
  text: string,
  mentions: readonly ChannelBotMention[] | undefined,
): ChannelBotMention[] {
  let end = 0

  return [...(mentions ?? [])]
    .sort((a, b) => a.start - b.start)
    .filter((mention) => {
      const holds =
        typeof mention.id === 'string' &&
        mention.id !== '' &&
        typeof mention.displayName === 'string' &&
        Number.isSafeInteger(mention.start) &&
        Number.isSafeInteger(mention.end) &&
        mention.start >= end &&
        isBotMentionMode(mention.mode) &&
        text.slice(mention.start, mention.end) === `@${mention.displayName}`

      if (holds) end = mention.end

      return holds
    })
}

/**
 * The occurrences as sent: the editor's text with its offsets, against the text a send carries.
 * That is the editor's, trimmed; anything else (a seed sent outright, say) is not the editor's
 * message, so its chips are not either: `[]`. Null when a chip no longer reads as itself.
 */
export function sentBotMentions(
  content: { text: string; botMentions: ChannelBotMention[] },
  sent: string,
): ChannelBotMention[] | null {
  if (content.botMentions.length === 0 || content.text.trim() !== sent) return []
  const leading = content.text.length - content.text.trimStart().length
  const shifted = content.botMentions.map((mention) => ({
    ...mention,
    start: mention.start - leading,
    end: mention.end - leading,
  }))

  return validBotMentions(sent, shifted).length === shifted.length ? shifted : null
}

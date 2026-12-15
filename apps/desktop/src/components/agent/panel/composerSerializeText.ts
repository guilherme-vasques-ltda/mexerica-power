// The composer's text as it sends: the editor's DOM walked to plain text, with each channel
// Bot chip's place in it (MEP-792).
import { botChipOf } from './composerBotMentions'

import type { ChannelBotMention } from '../../../api/mention-types'

// ------------------------------------------------------------------------
// Serialization: walk the editor's DOM and produce plain text. Mention
// chips serialize back to their underlying URL so the agent always receives
// the canonical link, not the human-friendly label.
// ------------------------------------------------------------------------
export function serializeNode(node: Node): string {
  const out = { text: '', botMentions: [] }

  serializeInto(node, out)

  return out.text
}

type Serialized = { text: string; botMentions: ChannelBotMention[] }

/** serializeNode, noting where each channel Bot chip lands in the text and its mode. */
function serializeInto(node: Node, out: Serialized): void {
  if (node.nodeType === Node.TEXT_NODE) {
    out.text += node.textContent ?? ''

    return
  }
  if (node.nodeName === 'BR') {
    out.text += '\n'

    return
  }
  if (!(node instanceof HTMLElement)) return
  const bot = botChipOf(node)

  if (bot) {
    const start = out.text.length

    out.text += `@${bot.displayName}`
    out.botMentions.push({ ...bot, start, end: out.text.length })
  } else if (node.dataset.atlasUrl) out.text += node.dataset.atlasUrl
  else if (node.dataset.imageRef) out.text += `[Image #${node.dataset.imageRef}]`
  else if (node.dataset.pastedText !== undefined) out.text += node.dataset.pastedText
  else {
    // Browsers wrap soft-broken lines in <div>/<p> on contenteditable.
    // Treat them as line breaks.
    if (node.nodeName === 'DIV' || node.nodeName === 'P') out.text += '\n'
    for (const child of node.childNodes) serializeInto(child, out)
  }
}

export function readEditorText(el: HTMLDivElement | null): string {
  return readEditorContent(el).text
}

/** The editor's text, as readEditorText reads it, and its Bot chips' places in it. */
export function readEditorContent(el: HTMLDivElement | null): Serialized {
  if (!el) return { text: '', botMentions: [] }
  const out: Serialized = { text: '', botMentions: [] }

  serializeInto(el, out)
  const leading = out.text.length - out.text.replace(/^\n+/, '').length

  return {
    text: out.text.slice(leading),
    botMentions: out.botMentions.map((mention) => ({
      ...mention,
      start: mention.start - leading,
      end: mention.end - leading,
    })),
  }
}

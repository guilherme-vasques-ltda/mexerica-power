// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { svg } from '../../../lib/atlas-link-mention/icons'
import { isAtlasUrl, renderMentionChip } from '../../../lib/atlasLinkMention'
import { pastesAsChip, splitPastedTextWithOffsets } from '../../../lib/pastedText'
import { composerDomText } from '../../../mexerica/chat/composerDomText'

import { isImageAttachmentPath } from './attachments'
import { pasteSegments } from './draftMentionSpans'
import { appendRestoredMentions, draftTextFragment } from './composerMentionChips'
import { pastePieces } from './composerPaste'
import { pastedTextChip } from './composerPastedText'

import type { AgentMessageMention } from '../../../api/agent-types'
import type { DraftMentionSpan, DraftPasteSpan } from './draftMentionSpans'

// Image references: an "Image #N" chip marks where the Nth attached image
// belongs in the message, and sends as the plain token `[Image #N]`.
const IMAGE_REF = /\[Image #(\d+)\]/

export function imageRefChip(n: number): HTMLElement {
  const chip = document.createElement('span')

  chip.className = 'atlas-mention'
  chip.contentEditable = 'false'
  chip.dataset.imageRef = String(n)
  chip.innerHTML = `${svg('image')}<span class="atlas-mention-label">Image #${String(n)}</span>`

  return chip
}

/** Put an "Image #N" chip at the caret for each image new to `attached`. */
export function insertImageRefs(
  el: HTMLDivElement,
  attached: string[],
  paths: string[],
  marker?: HTMLElement,
): boolean {
  const images = attached.filter(isImageAttachmentPath)
  const fresh = [...new Set(paths)].filter((p) => isImageAttachmentPath(p) && !images.includes(p))

  fresh.forEach((_, i) => {
    const chip = imageRefChip(images.length + i + 1)

    if (marker && i === 0) marker.replaceWith(chip)
    else insertChipIntoEditor(el, chip, { spaceAfter: false })
  })
  if (!fresh.length) marker?.remove()

  return fresh.length > 0
}

/** Drop the chips of a removed image and close the gap in the later numbers. */
export function renumberImageRefs(el: HTMLElement, removed: number) {
  for (const chip of el.querySelectorAll<HTMLElement>('[data-image-ref]')) {
    const n = Number(chip.dataset.imageRef)

    if (n === removed) chip.remove()
    else if (n > removed) chip.replaceWith(imageRefChip(n - 1))
  }
}

export const readEditorText = composerDomText

export function focusAtEnd(el: HTMLElement) {
  el.focus({ preventScroll: true })
  const caret = document.createRange()

  caret.selectNodeContents(el)
  caret.collapse(false)
  window.getSelection()?.removeAllRanges()
  window.getSelection()?.addRange(caret)
}

/** `focusAtEnd` on the next frame; returns its cancel, for an effect. */
export function focusAtEndSoon(ref: { current: HTMLElement | null }) {
  const frame = window.requestAnimationFrame(() => {
    if (ref.current) focusAtEnd(ref.current)
  })

  return () => window.cancelAnimationFrame(frame)
}

/**
 * Rebuild the editor from serialized text, turning Nuphos links back into
 * chips. `[Image #N]` becomes a chip only when the caller restores the same
 * images (a draft); a recalled message has none, so it stays plain text.
 */
export function restoreEditorText(
  el: HTMLDivElement,
  text: string,
  images = 0,
  mentions?: AgentMessageMention[],
  mentionSpans?: DraftMentionSpan[],
  pasteSpans?: DraftPasteSpan[],
) {
  const nodes: Node[] = []

  appendRestoredMentions(
    nodes,
    pasteSpans ? pasteSegments(text, pasteSpans) : splitPastedTextWithOffsets(text),
    pastedTextChip,
    (plain) => restoreLines(nodes, plain, images),
    { mentions, mentionSpans },
  )
  if (nodes.at(-1)?.nodeName === 'BR') nodes.push(document.createElement('br'))
  el.replaceChildren(...nodes)
}

function restoreLines(nodes: Node[], text: string, images: number) {
  text.split('\n').forEach((line, index) => {
    if (index > 0) {
      const br = document.createElement('br')

      br.dataset.composerBreak = ''
      nodes.push(br)
    }
    // split() with a capture group puts each reference's N at an odd index.
    line.split(IMAGE_REF).forEach((segment, i) => {
      if (i % 2) {
        const n = Number(segment)

        nodes.push(
          n >= 1 && n <= images ? imageRefChip(n) : document.createTextNode(`[Image #${segment}]`),
        )

        return
      }
      for (const part of segment.split(/(\S+)/)) {
        if (!part) continue
        nodes.push(isAtlasUrl(part) ? renderMentionChip(part) : document.createTextNode(part))
      }
    })
  })
}

// Mention chip insertion. The chip's icon + label are produced by
// renderMentionChip, which parses the URL into a typed target, picks an
// icon, and asynchronously refines the label by fetching the resource.
//
// `appendToEnd` forces the insertion to land at the editor tail even if the
// user's caret was parked mid-draft. The seeded "Open in chat" flow uses
// this so seeds never split an in-progress message.
export function insertMentionIntoEditor(
  el: HTMLDivElement,
  url: string,
  opts?: { appendToEnd?: boolean },
) {
  insertChipIntoEditor(el, renderMentionChip(url), opts)
}

function insertAtCaret(
  el: HTMLDivElement,
  appendToEnd: boolean | undefined,
  separator: ' ' | '\n' | undefined,
  insert: (range: Range) => ChildNode | null,
) {
  el.focus()
  const sel = window.getSelection()
  const atSel = !appendToEnd && sel && sel.rangeCount > 0 && el.contains(sel.anchorNode)
  const range = atSel ? sel.getRangeAt(0) : document.createRange()

  if (atSel) range.deleteContents()
  else {
    range.selectNodeContents(el)
    range.collapse(false)
  }
  if (separator) {
    const before = readEditorText(el)
    const hasSeparator = (separator === '\n' ? /\n$/ : /\s$/).test(before)

    if (before && !hasSeparator) {
      range.insertNode(document.createTextNode(separator))
      range.collapse(false)
    }
  }
  const last = insert(range)

  if (last) range.setStartAfter(last)
  if (last) range.collapse(true)
  sel?.removeAllRanges()
  sel?.addRange(range)
}

export function insertChipIntoEditor(
  el: HTMLDivElement,
  chip: HTMLElement,
  opts?: { appendToEnd?: boolean; spaceAfter?: boolean },
) {
  insertAtCaret(el, opts?.appendToEnd, ' ', (range) => {
    range.insertNode(chip)
    if (opts?.spaceAfter === false) return chip
    const trailing = document.createTextNode(' ')

    chip.after(trailing)

    return trailing
  })
}

export function insertTextIntoEditor(
  el: HTMLDivElement,
  text: string,
  opts?: { appendToEnd?: boolean; mentions?: AgentMessageMention[] },
) {
  insertAtCaret(el, opts?.appendToEnd, text.includes('\n') ? '\n' : ' ', (range) => {
    const { fragment, last } = draftTextFragment(text, opts?.mentions)

    range.insertNode(fragment)

    return last
  })
}

function pasteChip(el: HTMLDivElement, chip: HTMLElement) {
  insertAtCaret(el, false, undefined, (range) => {
    range.insertNode(chip)

    return chip
  })
}

export function handleComposerPasteText(el: HTMLDivElement, raw: string) {
  if (pastesAsChip(raw)) {
    pasteChip(el, pastedTextChip(raw))

    return
  }
  for (const piece of pastePieces(raw, isAtlasUrl)) {
    if ('url' in piece) pasteChip(el, renderMentionChip(piece.url))
    else document.execCommand('insertText', false, piece.text)
  }
}

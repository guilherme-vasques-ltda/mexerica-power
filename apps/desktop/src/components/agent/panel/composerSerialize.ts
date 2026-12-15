import { api } from '../../../api'
import { svg } from '../../../lib/atlas-link-mention/icons'
import { isAtlasUrl, renderMentionChip } from '../../../lib/atlasLinkMention'
import { pastesAsChip, splitPastedText } from '../../../lib/pastedText'

import { attachmentDragPaths } from './attachmentDrag'
import { botMentionChip, isBotMentionMode, validBotMentions } from './composerBotMentions'
import { nameChip } from './composerMentionChips'
import { pastePieces } from './composerPaste'
import { pastedTextChip } from './composerPastedText'
import { isImageAttachmentPath } from './attachments'
import { readEditorText } from './composerSerializeText'

import type { ComposerMemberMention } from './composerMentionChips'
import type { ChannelBotMention } from '../../../api/mention-types'

// An image chip sends as the plain token `[Image #N]`.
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
export function insertImageRefs(el: HTMLDivElement, attached: string[], paths: string[]): boolean {
  const images = attached.filter(isImageAttachmentPath)
  const fresh = [...new Set(paths)].filter((p) => isImageAttachmentPath(p) && !images.includes(p))

  fresh.forEach((_, i) => insertChipIntoEditor(el, imageRefChip(images.length + i + 1)))

  return fresh.length > 0
}

/** Drop the chips of a removed image and close the gap in the later numbers. */
export function renumberImageRefs(el: HTMLElement, removed: number) {
  for (const chip of el.querySelectorAll<HTMLElement>('[data-image-ref]')) {
    const n = Number(chip.dataset.imageRef)

    if (n === removed) {
      // Take the space the chip was inserted with, so no gap is left behind.
      const next = chip.nextSibling

      if (next?.nodeType === Node.TEXT_NODE)
        next.textContent = next.textContent?.replace(/^ /, '') ?? ''
      chip.remove()
    } else if (n > removed) chip.replaceWith(imageRefChip(n - 1))
  }
}

// Serialization lives in composerSerializeText; re-exported for the composer's callers.
export { readEditorContent, readEditorText, serializeNode } from './composerSerializeText'

/** Focus the editor with the caret after its last character. */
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

export function restoreEditorText(el: HTMLDivElement, ...args: Parameters<typeof restoredNodes>) {
  el.replaceChildren(...restoredNodes(...args))
}

/** The nodes `text` restores to: its chips back, a channel Bot's at each place it was. */
function restoredNodes(
  text: string,
  images = 0,
  botMentions?: readonly ChannelBotMention[],
  memberMentions?: readonly ComposerMemberMention[],
): Node[] {
  const nodes: Node[] = []
  let from = 0
  const restore = (part: string) => {
    for (const segment of splitPastedText(part)) {
      if (segment.pasted) nodes.push(pastedTextChip(segment.text))
      else restoreLines(nodes, segment.text, images)
    }
  }

  const mentions = [...validBotMentions(text, botMentions), ...(memberMentions ?? [])].sort(
    (a, b) => a.start - b.start,
  )

  for (const mention of mentions) {
    if (
      mention.start < from ||
      text.slice(mention.start, mention.end) !== `@${mention.displayName}`
    )
      continue
    restore(text.slice(from, mention.start))
    nodes.push(
      'mode' in mention && isBotMentionMode(mention.mode)
        ? botMentionChip(mention.id, mention.displayName, mention.mode)
        : nameChip(mention.displayName, mention.id),
    )
    from = mention.end
  }
  restore(text.slice(from))

  return nodes
}

function restoreLines(nodes: Node[], text: string, images: number) {
  text.split('\n').forEach((line, index) => {
    if (index > 0) nodes.push(document.createElement('br'))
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

/** A seeded link goes at the end so it never splits an in-progress draft. */
export function insertMentionIntoEditor(
  el: HTMLDivElement,
  url: string,
  opts?: { appendToEnd?: boolean },
) {
  insertChipIntoEditor(el, renderMentionChip(url), opts)
}

export function insertChipIntoEditor(
  el: HTMLDivElement,
  chip: HTMLElement,
  opts?: { appendToEnd?: boolean },
) {
  el.focus()
  const sel = window.getSelection()
  let range: Range

  if (!opts?.appendToEnd && sel && sel.rangeCount > 0 && el.contains(sel.anchorNode)) {
    range = sel.getRangeAt(0)
    range.deleteContents()
  } else {
    range = document.createRange()
    range.selectNodeContents(el)
    range.collapse(false)
  }
  // Pad the chip so it does not fuse with the preceding word.
  const before = readEditorText(el)

  if (before && !/\s$/.test(before)) {
    range.insertNode(document.createTextNode(' '))
    range.collapse(false)
  }
  range.insertNode(chip)
  const trailing = document.createTextNode(' ')

  chip.after(trailing)
  range.setStartAfter(trailing)
  range.setEndAfter(trailing)
  if (sel) {
    sel.removeAllRanges()
    sel.addRange(range)
  }
}

export function insertTextIntoEditor(
  el: HTMLDivElement,
  text: string,
  opts?: {
    appendToEnd?: boolean
    botMentions?: readonly ChannelBotMention[]
    memberMentions?: readonly ComposerMemberMention[]
  },
) {
  el.focus()
  const sel = window.getSelection()
  let range: Range

  if (!opts?.appendToEnd && sel && sel.rangeCount > 0 && el.contains(sel.anchorNode)) {
    range = sel.getRangeAt(0)
    range.deleteContents()
  } else {
    range = document.createRange()
    range.selectNodeContents(el)
    range.collapse(false)
  }
  const before = readEditorText(el)
  // A multi-line block starts on its own line; inline text only needs a space.
  const block = text.includes('\n')

  if (before && !(block ? /\n$/ : /\s$/).test(before)) {
    range.insertNode(document.createTextNode(block ? '\n' : ' '))
    range.collapse(false)
  }
  const nodes =
    opts?.botMentions?.length || opts?.memberMentions?.length
      ? restoredNodes(text, 0, opts.botMentions, opts.memberMentions)
      : [document.createTextNode(text)]
  const fragment = document.createDocumentFragment()

  fragment.append(...nodes)
  range.insertNode(fragment)
  range.setStartAfter(nodes.at(-1)!)
  range.setEndAfter(nodes.at(-1)!)
  if (sel) {
    sel.removeAllRanges()
    sel.addRange(range)
  }
}

/**
 * The local paths a drop attaches. An attachment dragged from another chat is
 * already a local file, so its path is used as-is; read synchronously, since
 * the drop's data is gone once the event returns.
 */
export function dropAttachmentPaths(dt: DataTransfer): Promise<string[]> {
  const dragged = attachmentDragPaths(dt)

  return dragged.length > 0 ? Promise.resolve(dragged) : saveClipboardAttachments(dt)
}

export async function saveClipboardAttachments(data: DataTransfer): Promise<string[]> {
  // Real local paths (dropped/pasted Finder items) are used AS-IS, like the
  // file/folder picker. Only clipboard bytes with no local path (e.g. a pasted
  // screenshot) are written to a temp file. Routing real paths through
  // savePastedAttachments recursively copied them — instant for a small file,
  // but multi-second for a large dropped folder (e.g. ~/go).
  const directPaths = new Set<string>()
  const files: { name: string; type: string; bytes: ArrayBuffer }[] = []
  const clipboardFiles = Array.from(data.files)
  const itemFiles = Array.from(data.items)
    .filter((item) => item.kind === 'file')
    .map((item) => item.getAsFile())
    .filter((file): file is File => file !== null)
  const allFiles = [...clipboardFiles, ...itemFiles].filter(
    (file, index, list) =>
      list.findIndex(
        (candidate) => candidate.name === file.name && candidate.size === file.size,
      ) === index,
  )

  for (const file of allFiles) {
    const filePath = api.getPathForFile(file)

    if (filePath) {
      directPaths.add(filePath)
      continue
    }
    files.push({
      name: file.name || `pasted-${String(files.length + 1)}`,
      type: file.type,
      bytes: await file.arrayBuffer(),
    })
  }

  const savedFromBytes =
    files.length > 0 ? await api.savePastedAttachments({ paths: [], files }) : []

  return [...directPaths, ...savedFromBytes]
}

export function handleComposerPasteText(
  el: HTMLDivElement,
  raw: string,
  insertMention: (url: string) => void,
) {
  if (pastesAsChip(raw)) {
    insertChipIntoEditor(el, pastedTextChip(raw))

    return
  }
  for (const piece of pastePieces(raw, isAtlasUrl)) {
    if ('url' in piece) insertMention(piece.url)
    else document.execCommand('insertText', false, piece.text)
  }
}

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

export const MAX_ATTACHMENTS = 10

export type AttachmentKind = 'img' | 'vid' | 'aud' | 'arq'

const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|avif|svg|bmp|ico)$/i
const VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v|mkv|avi)$/i
const AUDIO_EXT_RE = /\.(mp3|wav|ogg|m4a|flac|aac|opus)$/i

export function classifyAttachmentKind(mimeType: string, fileName: string): AttachmentKind {
  const mime = mimeType.toLowerCase()

  if (mime.startsWith('image/') || IMAGE_EXT_RE.test(fileName)) return 'img'
  if (mime.startsWith('video/') || VIDEO_EXT_RE.test(fileName)) return 'vid'
  if (mime.startsWith('audio/') || AUDIO_EXT_RE.test(fileName)) return 'aud'

  return 'arq'
}

/**
 * Assigns short citation tags (`@img1`, `@vid1`, `@aud1`, `@arq1`) while preserving
 * existing tags so removing an earlier attachment never shifts references already typed.
 */
export function assignAttachmentTags<T extends { name: string; mimeType: string; tag?: string }>(
  items: T[],
): (T & { tag: string; kind: AttachmentKind })[] {
  const maxByKind: Record<AttachmentKind, number> = { img: 0, vid: 0, aud: 0, arq: 0 }
  const usedTags = new Set<string>()
  const tagRe = /^@(img|vid|aud|arq)(\d+)$/

  for (const item of items) {
    const match = item.tag ? tagRe.exec(item.tag) : null

    if (match && !usedTags.has(item.tag!)) {
      const k = match[1] as AttachmentKind
      const num = Number(match[2])

      if (Number.isInteger(num) && num > 0) {
        usedTags.add(item.tag!)
        if (num > maxByKind[k]) maxByKind[k] = num
      }
    }
  }

  const assigned = new Set<string>()

  return items.map((item) => {
    const kind = classifyAttachmentKind(item.mimeType, item.name)
    const match = item.tag ? tagRe.exec(item.tag) : null

    if (match && match[1] === kind && !assigned.has(item.tag!)) {
      assigned.add(item.tag!)

      return { ...item, kind, tag: item.tag! }
    }
    maxByKind[kind] += 1
    let tag = `@${kind}${maxByKind[kind]}`

    while (usedTags.has(tag) || assigned.has(tag)) {
      maxByKind[kind] += 1
      tag = `@${kind}${maxByKind[kind]}`
    }
    assigned.add(tag)

    return {
      ...item,
      kind,
      tag,
    }
  })
}

export function formatFileSize(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return ''
  if (bytes < 1024) return `${Math.round(bytes)} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`
  }

  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

/** Joins blocks written apart: a label in a text follows the file of its own block to its new number. */
export function joinAttachmentBlocks<T extends { name: string; mimeType: string; tag?: string }>(
  blocks: { text: string; files: T[] }[],
): { text: string; files: (T & { tag: string; kind: AttachmentKind })[] } {
  const files = assignAttachmentTags(blocks.flatMap((block) => block.files))
  let next = 0
  const texts = blocks.map((block) => {
    const renamed = new Map(block.files.map((file) => [file.tag, files[next++]!.tag]))

    return block.text.replace(
      /(?<!\w)@(?:img|vid|aud|arq)\d+(?!\w)/g,
      (tag) => renamed.get(tag) ?? tag,
    )
  })

  return { text: texts.filter(Boolean).join('\n\n'), files }
}

/** Builds a compact attachment index so `@img1`/`@arq1` references resolve unambiguously for the bot. */
export function formatAttachmentTagLegend(
  items: { tag: string; name: string; size?: number }[],
): string {
  if (items.length === 0) return ''
  const entries = items.map((item) => {
    const size = formatFileSize(item.size)

    return size ? `${item.tag} = ${item.name} (${size})` : `${item.tag} = ${item.name}`
  })

  return `[Anexos: ${entries.join(' · ')}]`
}

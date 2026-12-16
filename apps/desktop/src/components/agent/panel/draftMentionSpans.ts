import type { AgentMessageMention } from '../../../api/agent-types'

export const MENTION_ATTR = 'data-mention-user-id'

export type DraftMentionSpan = AgentMessageMention & { offset: number }

type MinimalDomNode = {
  nodeType?: number
  nodeName?: string
  textContent?: string | null
  childNodes?: ArrayLike<MinimalDomNode>
  dataset?: Record<string, string | undefined>
  getAttribute?: (name: string) => string | null
}

function datasetText(ds: Record<string, string | undefined> | undefined): string | null {
  if (ds?.atlasUrl) return ds.atlasUrl
  if (ds?.imageRef) return `[Image #${ds.imageRef}]`

  return ds?.pastedText ?? null
}

/**
 * Every mention chip in the editor with its UTF-16 offset in `readEditorText(el)`, so draft
 * reloads never convert a preceding plain-text `@Name` into a chip or shift later recipients.
 */
export function mentionedChipOffsets(el: HTMLElement | null): DraftMentionSpan[] {
  const root = el as MinimalDomNode | null

  if (!root?.childNodes) return []
  let raw = ''
  const spans: DraftMentionSpan[] = []

  const walk = (node: MinimalDomNode) => {
    if (node.nodeType === 3) {
      raw += node.textContent ?? ''

      return
    }
    if (node.nodeName === 'BR') {
      raw += '\n'

      return
    }
    if (node.nodeType !== 1 && node !== root) return
    const dsText = datasetText(node.dataset)

    if (dsText !== null) {
      raw += dsText

      return
    }
    const id = node.getAttribute?.(MENTION_ATTR)

    if (id) {
      const text = node.textContent ?? ''
      const displayName = text.replace(/^@/, '')

      if (displayName && text === `@${displayName}`)
        spans.push({ offset: raw.length, id, displayName })
      raw += text

      return
    }
    if (node !== root && (node.nodeName === 'DIV' || node.nodeName === 'P')) raw += '\n'
    for (const child of Array.from(node.childNodes ?? [])) walk(child)
  }

  walk(root)
  const trimmedLead = raw.length - raw.replace(/^\n+/, '').length

  return spans
    .map((span) => ({ ...span, offset: span.offset - trimmedLead }))
    .filter((span) => span.offset >= 0)
}

export function parseMentionSpans(value: unknown): DraftMentionSpan[] | undefined {
  if (!Array.isArray(value)) return undefined
  const spans = value.flatMap((item: Partial<DraftMentionSpan> | null) =>
    typeof item?.id === 'string' &&
    item.id &&
    typeof item.displayName === 'string' &&
    item.displayName &&
    typeof item.offset === 'number' &&
    Number.isSafeInteger(item.offset) &&
    item.offset >= 0
      ? [{ offset: item.offset, id: item.id, displayName: item.displayName }]
      : [],
  )

  return spans.length > 0 ? spans : undefined
}

export const CALLOUT_TYPES = ['note', 'tip', 'important', 'warning', 'caution'] as const

export type CalloutType = (typeof CALLOUT_TYPES)[number]

const CALLOUT_TYPE_SET: ReadonlySet<string> = new Set(CALLOUT_TYPES)

type MdastNode = {
  type: string
  value?: string
  children?: MdastNode[]
  data?: {
    hProperties?: Record<string, unknown>
    [key: string]: unknown
  }
}

export function isCalloutType(value: unknown): value is CalloutType {
  return typeof value === 'string' && CALLOUT_TYPE_SET.has(value)
}

/** Parses a GitHub-style callout marker line like `[!TIP]` or `[!WARNING] Careful`. */
export function parseCalloutMarker(line: string): { type: CalloutType; title?: string } | null {
  const trimmed = line.trim()

  if (!trimmed.startsWith('[!')) return null
  const close = trimmed.indexOf(']')

  if (close < 3) return null
  const type = trimmed.slice(2, close).toLowerCase()

  if (!isCalloutType(type)) return null
  const tail = trimmed.slice(close + 1)

  if (tail.length === 0) return { type }
  if (!tail.startsWith(' ') && !tail.startsWith('\t')) return null
  const title = tail.trim()

  return title.length > 0 ? { type, title } : { type }
}

function stripMarkerFromParagraph(
  node: MdastNode,
  firstBlock: MdastNode,
  firstInline: MdastNode,
  newlineIndex: number,
  hasTitle: boolean,
): boolean {
  const children = firstBlock.children ?? []

  if (newlineIndex >= 0) {
    const rest = (firstInline.value ?? '').slice(newlineIndex + 1)

    if (rest.length > 0) {
      firstInline.value = rest
    } else {
      children.shift()
      if (children[0]?.type === 'break') children.shift()
    }
  } else if (children.length === 1) {
    node.children?.shift()
  } else if (children[1]?.type === 'break') {
    children.splice(0, 2)
  } else {
    if (hasTitle) return false
    children.shift()
  }

  if (children.length === 0 && node.children?.[0] === firstBlock) {
    node.children.shift()
  }

  return true
}

function transformBlockquote(node: MdastNode): void {
  const firstBlock = node.children?.[0]

  if (firstBlock?.type !== 'paragraph' || !firstBlock.children?.length) return
  const firstInline = firstBlock.children[0]

  if (firstInline.type !== 'text' || typeof firstInline.value !== 'string') return

  const newlineIndex = firstInline.value.indexOf('\n')
  const firstLine = newlineIndex >= 0 ? firstInline.value.slice(0, newlineIndex) : firstInline.value
  const parsed = parseCalloutMarker(firstLine)

  if (!parsed) return
  if (
    !stripMarkerFromParagraph(node, firstBlock, firstInline, newlineIndex, Boolean(parsed.title))
  ) {
    return
  }

  node.data = {
    ...node.data,
    hProperties: {
      ...node.data?.hProperties,
      'data-callout': parsed.type,
      ...(parsed.title ? { 'data-callout-title': parsed.title } : {}),
    },
  }
}

function visit(node: MdastNode): void {
  if (node.children) {
    for (const child of node.children) visit(child)
  }
  if (node.type === 'blockquote') transformBlockquote(node)
}

function runCalloutsTransform(tree: MdastNode): void {
  visit(tree)
}

/** Remark plugin: marks GitHub callout blockquotes (`> [!NOTE]` etc.) with `data-callout`. */
export function remarkCallouts() {
  return runCalloutsTransform
}

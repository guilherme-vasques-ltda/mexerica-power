import { parseBlock } from '@mexerica/chat-ui'

export const SOURCE_CITATION_HREF_PREFIX = '#mexerica-source-'

type MdastNode = {
  type: string
  lang?: string | null
  value?: string
  url?: string
  children?: MdastNode[]
}

const SKIP_PARENTS = new Set([
  'code',
  'inlineCode',
  'link',
  'linkReference',
  'definition',
  'footnoteDefinition',
])

const CITATION_PATTERN = /\[([1-9]\d{0,2})\]/gu

/** Parses `#mexerica-source-2` into `2`, or returns `null` for any other href. */
export function parseSourceCitationHref(href: string | undefined): number | null {
  if (!href?.startsWith(SOURCE_CITATION_HREF_PREFIX)) return null
  const raw = href.slice(SOURCE_CITATION_HREF_PREFIX.length)

  if (!/^[1-9]\d{0,2}$/u.test(raw)) return null
  const id = Number(raw)

  return Number.isSafeInteger(id) && id > 0 ? id : null
}

function tryParseSourcesIds(raw: string, out: Set<number>): void {
  let json: unknown

  try {
    json = JSON.parse(raw) as unknown
  } catch {
    return
  }
  const parsed = parseBlock(json)

  if (!parsed.ok || parsed.block.type !== 'sources') return
  for (const item of parsed.block.props.items) out.add(item.id)
}

/** Collects valid `sources` item IDs declared in `mexerica-ui` fences within the same Markdown tree. */
export function collectSourcesIdsFromTree(node: MdastNode, out = new Set<number>()): Set<number> {
  if (node.type === 'code' && node.lang?.trim().toLowerCase() === 'mexerica-ui' && node.value) {
    tryParseSourcesIds(node.value, out)
  }
  if (node.children) {
    for (const child of node.children) collectSourcesIdsFromTree(child, out)
  }

  return out
}

function splitCitations(value: string, validIds: ReadonlySet<number>): MdastNode[] | null {
  let last = 0
  const nodes: MdastNode[] = []

  CITATION_PATTERN.lastIndex = 0
  for (let match = CITATION_PATTERN.exec(value); match; match = CITATION_PATTERN.exec(value)) {
    const start = match.index
    const end = start + match[0].length
    const prev = start > 0 ? value[start - 1] : ''
    const next = end < value.length ? value[end] : ''

    // Preserve escaped brackets, Markdown links `[1](...)`, reference links `[1][a]`, and footnotes `[^1]`.
    if (prev === '\\' || next === '(' || next === '[') continue
    const id = Number(match[1])

    if (!validIds.has(id)) continue
    if (start > last) nodes.push({ type: 'text', value: value.slice(last, start) })
    nodes.push({
      type: 'link',
      url: `${SOURCE_CITATION_HREF_PREFIX}${String(id)}`,
      children: [{ type: 'text', value: String(id) }],
    })
    last = end
  }

  if (nodes.length === 0) return null
  if (last < value.length) nodes.push({ type: 'text', value: value.slice(last) })

  return nodes
}

function replaceCitationsInNode(node: MdastNode, validIds: ReadonlySet<number>): void {
  if (!node.children || SKIP_PARENTS.has(node.type)) return
  const nextChildren: MdastNode[] = []

  for (const child of node.children) {
    if (child.type === 'text' && child.value) {
      const replaced = splitCitations(child.value, validIds)

      if (replaced) {
        nextChildren.push(...replaced)
        continue
      }
    } else {
      replaceCitationsInNode(child, validIds)
    }
    nextChildren.push(child)
  }
  node.children = nextChildren
}

/**
 * Remark plugin (MEP-1095): turns `[n]` prose markers into clickable citation anchors when a
 * matching `sources` block exists in the same message. Without a matching source ID, `[n]` stays text.
 */
export function remarkSourceCitations(extraIds?: ReadonlySet<number>) {
  return (tree: MdastNode): void => {
    const validIds = collectSourcesIdsFromTree(tree)

    if (extraIds) {
      for (const id of extraIds) validIds.add(id)
    }
    if (validIds.size === 0) return
    replaceCitationsInNode(tree, validIds)
  }
}

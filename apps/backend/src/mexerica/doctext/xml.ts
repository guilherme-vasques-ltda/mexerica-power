// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { DocExtractError, checkDeadline } from './types'

export type XmlNode = {
  name: string
  rawName: string
  attrs: Record<string, string>
  children: XmlNode[]
  text: string
}

const DOCTYPE_OR_ENTITY_RE = /<!\s*(?:DOCTYPE|ENTITY)\b/iu
const MAX_XML_DEPTH = 256
const MAX_XML_NODES = 500_000

const XML_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
}

export function decodeXmlEntities(input: string): string {
  if (!input.includes('&')) return input

  return input.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/giu, (raw, body: string) => {
    const lower = body.toLowerCase()

    if (Object.hasOwn(XML_ENTITIES, lower)) return XML_ENTITIES[lower]!
    if (body.startsWith('#x') || body.startsWith('#X')) {
      const cp = Number.parseInt(body.slice(2), 16)

      return isValidXmlCodePoint(cp) ? String.fromCodePoint(cp) : ''
    }
    if (body.startsWith('#')) {
      const cp = Number.parseInt(body.slice(1), 10)

      return isValidXmlCodePoint(cp) ? String.fromCodePoint(cp) : ''
    }

    return raw
  })
}

function isValidXmlCodePoint(cp: number): boolean {
  return cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff)
}

function localNameOf(rawName: string): string {
  const colon = rawName.indexOf(':')

  return colon >= 0 ? rawName.slice(colon + 1) : rawName
}

function parseAttributes(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  let i = 0

  while (i < raw.length) {
    while (i < raw.length && /\s/u.test(raw[i]!)) i++
    const eq = raw.indexOf('=', i)

    if (eq < 0) break
    const key = raw.slice(i, eq).trim()

    i = eq + 1
    while (i < raw.length && /\s/u.test(raw[i]!)) i++
    const quote = raw[i]

    if (quote !== '"' && quote !== "'") break
    const endQuote = raw.indexOf(quote, i + 1)

    if (endQuote < 0) break
    const val = decodeXmlEntities(raw.slice(i + 1, endQuote))

    if (key) {
      attrs[key] = val
      const local = localNameOf(key)

      if (local !== key && !(local in attrs)) attrs[local] = val
    }
    i = endQuote + 1
  }

  return attrs
}

function skipSpecial(xml: string, pos: number): { next: number; cdata?: string } {
  if (xml.startsWith('<!--', pos)) {
    const end = xml.indexOf('-->', pos + 4)

    return { next: end < 0 ? xml.length : end + 3 }
  }
  if (xml.startsWith('<![CDATA[', pos)) {
    const end = xml.indexOf(']]>', pos + 9)

    if (end < 0) throw new DocExtractError('error', 'Unterminated XML CDATA section')

    return { next: end + 3, cdata: xml.slice(pos + 9, end) }
  }
  if (xml.startsWith('<?', pos)) {
    const end = xml.indexOf('?>', pos + 2)

    return { next: end < 0 ? xml.length : end + 2 }
  }
  const end = xml.indexOf('>', pos + 1)

  return { next: end < 0 ? xml.length : end + 1 }
}

function findTagEnd(xml: string, start: number): number {
  let quote: string | null = null

  for (let i = start; i < xml.length; i++) {
    const ch = xml[i]!

    if (quote) {
      if (ch === quote) quote = null
    } else if (ch === '"' || ch === "'") {
      quote = ch
    } else if (ch === '>') {
      return i
    }
  }

  return -1
}

export function parseXml(xml: string, deadlineAt?: number): XmlNode {
  if (DOCTYPE_OR_ENTITY_RE.test(xml)) {
    throw new DocExtractError('error', 'XML DOCTYPE/ENTITY declarations are forbidden')
  }
  const root: XmlNode = { name: '#root', rawName: '#root', attrs: {}, children: [], text: '' }
  const stack: XmlNode[] = [root]
  let pos = 0
  let nodeCount = 0

  while (pos < xml.length) {
    if (nodeCount % 2000 === 0) checkDeadline(deadlineAt)
    const lt = xml.indexOf('<', pos)

    if (lt < 0) {
      const tail = decodeXmlEntities(xml.slice(pos))

      if (tail) stack[stack.length - 1]!.text += tail
      break
    }
    if (lt > pos) {
      const textChunk = decodeXmlEntities(xml.slice(pos, lt))
      const top = stack[stack.length - 1]!

      top.text += textChunk
    }
    if (
      xml.startsWith('<!--', lt) ||
      xml.startsWith('<![CDATA[', lt) ||
      xml.startsWith('<?', lt) ||
      xml.startsWith('<!', lt)
    ) {
      const special = skipSpecial(xml, lt)

      if (special.cdata !== undefined) stack[stack.length - 1]!.text += special.cdata
      pos = special.next
      continue
    }
    const gt = findTagEnd(xml, lt + 1)

    if (gt < 0) break
    const rawInside = xml.slice(lt + 1, gt).trim()

    pos = gt + 1
    if (!rawInside) continue
    if (rawInside.startsWith('/')) {
      const closeName = localNameOf(rawInside.slice(1).trim())

      if (stack.length > 1) {
        if (stack[stack.length - 1]!.name === closeName) {
          stack.pop()
        } else {
          const idx = stack.findLastIndex((n, i) => i > 0 && n.name === closeName)

          if (idx > 0) stack.length = idx
        }
      }
      continue
    }
    const selfClosing = rawInside.endsWith('/')
    const body = selfClosing ? rawInside.slice(0, -1).trim() : rawInside
    const spaceIdx = body.search(/\s/u)
    const rawName = spaceIdx < 0 ? body : body.slice(0, spaceIdx)
    const attrText = spaceIdx < 0 ? '' : body.slice(spaceIdx + 1)
    const node: XmlNode = {
      name: localNameOf(rawName),
      rawName,
      attrs: attrText ? parseAttributes(attrText) : {},
      children: [],
      text: '',
    }

    nodeCount++
    if (nodeCount > MAX_XML_NODES) throw new DocExtractError('error', 'XML node limit exceeded')
    stack[stack.length - 1]!.children.push(node)
    if (!selfClosing) {
      if (stack.length >= MAX_XML_DEPTH) throw new DocExtractError('error', 'XML nesting too deep')
      stack.push(node)
    }
  }

  return root
}

export function childByName(node: XmlNode, name: string): XmlNode | undefined {
  return node.children.find((child) => child.name === name)
}

export function childrenByName(node: XmlNode, name: string): XmlNode[] {
  return node.children.filter((child) => child.name === name)
}

export function parseRelationships(
  relsXml: string | null,
  basePartPath: string,
): Map<string, string> {
  const map = new Map<string, string>()

  if (!relsXml) return map
  const root = parseXml(relsXml)
  const relsNode = childByName(root, 'Relationships') ?? root

  for (const rel of childrenByName(relsNode, 'Relationship')) {
    const id = rel.attrs.Id
    const target = rel.attrs.Target
    const targetMode = rel.attrs.TargetMode

    if (!id || !target || targetMode === 'External') continue
    const resolved = resolveZipRelPath(basePartPath, target)

    if (resolved) map.set(id, resolved)
  }

  return map
}

export function resolveZipRelPath(basePartPath: string, target: string): string | null {
  if (target.includes('\0') || target.includes('\\')) return null
  const cleanTarget = target.split('#')[0]?.split('?')[0] ?? ''

  if (!cleanTarget) return null
  const baseParts = cleanTarget.startsWith('/')
    ? []
    : basePartPath.split('/').slice(0, -1).filter(Boolean)

  for (const segment of cleanTarget.split('/')) {
    if (!segment || segment === '.') continue
    if (segment === '..') {
      if (baseParts.length === 0) return null
      baseParts.pop()
    } else {
      baseParts.push(segment)
    }
  }

  return baseParts.join('/')
}

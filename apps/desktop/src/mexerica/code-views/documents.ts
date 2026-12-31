import type { DataNode } from './nodes.ts'
import type { Node as YamlNode } from 'yaml'

const MAX_DEPTH = 100

/** Elements with the same name in a row are a list; one with only text is a value. */
function readElement(element: Element, depth: number): DataNode {
  if (depth > MAX_DEPTH) throw new Error('Too deep')
  const entries: [string, DataNode][] = [...element.attributes].map(({ name, value }) => [
    name,
    { kind: 'value', text: value },
  ])
  const attributes = entries.length
  let hasText = false

  for (const child of element.childNodes) {
    if (child.nodeType === 1) {
      const inner = child as Element

      entries.push([inner.tagName, readElement(inner, depth + 1)])
    } else if ((child.nodeType === 3 || child.nodeType === 4) && child.nodeValue?.trim()) {
      hasText = true
      entries.push(['', { kind: 'value', text: child.nodeValue.trim() }])
    }
  }
  const [first] = entries

  if (!first) return { kind: 'value', text: '' }
  if (attributes === 0 && entries.length === 1 && hasText) return first[1]
  if (
    attributes === 0 &&
    entries.length > 1 &&
    entries.every(([name]) => name && name === first[0])
  )
    return { kind: 'list', items: entries.map(([, node]) => node), of: first[0] }

  return { kind: 'group', entries }
}

/** The browser's own parser reads it without running or loading anything. */
export function parseXml(source: string): DataNode | null {
  // Entities of its own could repeat themselves into a huge text.
  if (/<!ENTITY/i.test(source)) return null
  const root = new DOMParser().parseFromString(source.trim(), 'text/xml')
    .documentElement as Element | null

  if (
    !root ||
    root.getElementsByTagName('parsererror').length > 0 ||
    root.tagName === 'parsererror'
  )
    return null
  try {
    return { kind: 'group', entries: [[root.tagName, readElement(root, 0)]] }
  } catch {
    return null
  }
}

/** YAML keeps each value as written. One with links between its parts stays as code. */
export async function parseYaml(source: string): Promise<DataNode | null> {
  const { isAlias, isMap, isScalar, isSeq, parseAllDocuments } = await import('yaml')
  const text = (node: unknown): string => {
    if (!isScalar(node)) throw new Error('Not a plain name')

    return node.type === 'PLAIN'
      ? (node.source ?? '')
      : typeof node.value === 'string'
        ? node.value
        : ''
  }
  const read = (node: YamlNode | null, depth: number): DataNode => {
    if (depth > MAX_DEPTH || isAlias(node)) throw new Error('Not plain data')
    if (isMap(node))
      return {
        kind: 'group',
        entries: node.items.map(({ key, value }) => [
          text(key),
          read(value as YamlNode | null, depth + 1),
        ]),
      }
    if (isSeq(node))
      return {
        kind: 'list',
        items: node.items.map((item) => read(item as YamlNode | null, depth + 1)),
      }

    return node
      ? { kind: 'value', text: text(node), bare: isScalar(node) && node.type === 'PLAIN' }
      : { kind: 'value', text: '' }
  }

  try {
    // A drawn message for each error would freeze the window when there are thousands.
    const options = { schema: 'failsafe', uniqueKeys: false, prettyErrors: false } as const
    const documents = [...parseAllDocuments(source, options)]

    if (documents.some(({ errors }) => errors.length > 0)) return null
    const items = documents.map(({ contents }) => read(contents as YamlNode | null, 0))
    const node: DataNode | undefined = items.length > 1 ? { kind: 'list', items } : items[0]

    return node && node.kind !== 'value' ? node : null
  } catch {
    return null
  }
}

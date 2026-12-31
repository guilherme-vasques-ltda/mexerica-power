import type { DataNode } from './nodes.ts'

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

import type { DataNode } from '../../../../../packages/code-detect/src/nodes.ts'
import type { Node as YamlNode } from 'yaml'

const MAX_DEPTH = 100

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

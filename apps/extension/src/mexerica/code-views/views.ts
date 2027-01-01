import {
  isJson,
  parseJson,
  parseTable,
  type DataNode,
} from '../../../../../packages/code-detect/src/nodes'
import { parseXml } from '../../../../../packages/code-detect/src/xml'

import { parsePlainYaml } from './plain-yaml'

/** What a block can show besides its code. */
export type CodeView =
  { kind: 'data'; node: DataNode } | { kind: 'table'; rows: string[][] } | { kind: 'text' }

const MAX = 300_000
const TEXT_MAX = 60_000
const KEPT = 50

const data = (node: DataNode | null): CodeView | null =>
  node && node.kind !== 'value' ? { kind: 'data', node } : null

function find(language: string, source: string): CodeView | null {
  if (source.length > MAX) return null
  switch (language) {
    case 'json':
    case 'jsonl':
    case 'ndjson':
      return isJson(source) ? data(parseJson(source)) : null
    case 'yaml':
    case 'yml':
      return data(parsePlainYaml(source))
    case 'xml':
      return data(parseXml(source))
    case 'csv':
    case 'tsv': {
      const rows = parseTable(source)

      return rows.length > 1 && (rows[0]?.length ?? 0) > 1 ? { kind: 'table', rows } : null
    }
    case 'markdown':
    case 'md':
      return source.length <= TEXT_MAX && source.trim() ? { kind: 'text' } : null
    default:
      return null
  }
}

// The panel draws the whole list again on every change, so what was read is kept.
const kept = new Map<string, CodeView | null>()

/** Null when the code is all there is to see. Pages and drawings stay as code. */
export function codeView(language: string, source: string): CodeView | null {
  const key = `${language}\n${source}`
  const known = kept.get(key)

  if (known !== undefined) return known
  const view = find(language, source)

  kept.set(key, view)
  if (kept.size > KEPT) kept.delete(kept.keys().next().value ?? key)

  return view
}

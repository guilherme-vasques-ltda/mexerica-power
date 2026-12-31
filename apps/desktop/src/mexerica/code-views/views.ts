import { isJson, parseJson, parseTable } from '../../../../../packages/code-detect/src/nodes.ts'
import { parseXml } from '../../../../../packages/code-detect/src/xml.ts'

import { isHeavyDrawing } from '../svg-frame/heavyDrawing.ts'

import { parseYaml } from './documents.ts'
import { drawingIn, PAGE_MAX } from './inertPage.ts'

import type { DataNode } from '../../../../../packages/code-detect/src/nodes.ts'

export type CodeView =
  | { kind: 'data'; read: () => DataNode | null }
  | { kind: 'table'; read: () => string[][] }
  | { kind: 'page' }
  | { kind: 'text' }

const DOCUMENT_MAX = 300_000
const TEXT_MAX = 100_000
const JSON_MAX = 5_000_000
// Enough of a table to tell that it is one.
const START = 20_000

const data = (node: DataNode | null): CodeView | null =>
  node && node.kind !== 'value' ? { kind: 'data', read: () => node } : null

type Finder = (source: string) => CodeView | null | Promise<CodeView | null>

const json: Finder = (source) =>
  source.length <= JSON_MAX && isJson(source)
    ? { kind: 'data', read: () => parseJson(source) }
    : null

const yaml: Finder = (source) =>
  source.length <= DOCUMENT_MAX ? parseYaml(source).then(data) : null

const table: Finder = (source) => {
  if (source.length > JSON_MAX) return null
  const start = parseTable(source.slice(0, START))

  return start.length > 1 && (start[0]?.length ?? 0) > 1
    ? { kind: 'table', read: () => parseTable(source) }
    : null
}

const drawing: Finder = (source) =>
  source.length <= PAGE_MAX && drawingIn(source) !== undefined && !isHeavyDrawing(source)
    ? { kind: 'page' }
    : null

const xml: Finder = (source) =>
  drawing(source) ?? (source.length <= DOCUMENT_MAX ? data(parseXml(source)) : null)

const page: Finder = (source) =>
  source.length <= PAGE_MAX && /<[a-z]/i.test(source) && !isHeavyDrawing(source)
    ? { kind: 'page' }
    : null

const text: Finder = (source) =>
  source.length <= TEXT_MAX && source.trim() ? { kind: 'text' } : null

const FINDERS = new Map<string, Finder>([
  ['json', json],
  ['jsonl', json],
  ['ndjson', json],
  ['yaml', yaml],
  ['yml', yaml],
  ['xml', xml],
  ['csv', table],
  ['tsv', table],
  ['html', page],
  ['htm', page],
  ['svg', drawing],
  ['markdown', text],
  ['md', text],
])

/** The languages that may have something better than their code to show. */
export const VIEW_LANGUAGES = [...FINDERS.keys()]

/** What a block can show besides its code, or null when the code is all there is to see. */
export const codeView: (language: string, source: string) => ReturnType<Finder> = (
  language,
  source,
) => FINDERS.get(language)?.(source) ?? null

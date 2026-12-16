// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { chunkTextByLength } from './normalize'
import { finalizeDocument } from './quality'
import { DEFAULT_DOC_LIMITS, DocExtractError, checkDeadline } from './types'
import { childByName, parseXml } from './xml'
import { openZipArchive } from './zip'

import type { DocLimits, ExtractedDocument } from './types'
import type { XmlNode } from './xml'

const SKIP_PARAGRAPH_NODES = new Set(['pPr', 'rPr', 'del', 'moveFrom', 'instrText', 'proofErr'])
const SKIP_RUN_NODES = new Set(['rPr', 'delText', 'instrText'])

function headingPrefix(pNode: XmlNode): string {
  const pPr = childByName(pNode, 'pPr')
  const styleVal = pPr ? childByName(pPr, 'pStyle')?.attrs.val : undefined

  if (!styleVal) return ''
  const match = /^Heading([1-6])$/iu.exec(styleVal) ?? /^Título\s*([1-6])$/iu.exec(styleVal)

  if (match) return `${'#'.repeat(Number(match[1]))} `
  if (styleVal === 'Title') return '# '
  if (styleVal === 'Subtitle') return '## '

  return ''
}

function extractRunText(node: XmlNode): string {
  let out = ''

  if (node.name === 't' && node.text) out += node.text
  if (node.name === 'tab') out += '\t'
  if (node.name === 'br' || node.name === 'cr') out += '\n'

  for (const child of node.children) {
    if (SKIP_RUN_NODES.has(child.name)) continue
    out += extractRunText(child)
  }

  return out
}

function extractParagraphText(pNode: XmlNode): string {
  const parts: string[] = []

  const walk = (node: XmlNode) => {
    for (const child of node.children) {
      if (SKIP_PARAGRAPH_NODES.has(child.name)) continue
      if (child.name === 'r') {
        parts.push(extractRunText(child))
      } else if (child.name === 't') {
        parts.push(child.text)
      } else if (child.name === 'tab') {
        parts.push('\t')
      } else if (child.name === 'br' || child.name === 'cr') {
        parts.push('\n')
      } else {
        walk(child)
      }
    }
  }

  walk(pNode)
  const text = parts.join('').trim()

  if (!text) return ''

  return `${headingPrefix(pNode)}${text}`
}

function extractTableLines(tblNode: XmlNode): string[] {
  const rows: string[] = []

  for (const tr of tblNode.children) {
    if (tr.name !== 'tr') continue
    const cells: string[] = []

    for (const tc of tr.children) {
      if (tc.name !== 'tc') continue
      const cellParts: string[] = []

      for (const child of tc.children) {
        if (child.name === 'p') {
          const text = extractParagraphText(child)

          if (text) cellParts.push(text)
        } else if (child.name === 'tbl') {
          cellParts.push(...extractTableLines(child))
        }
      }
      cells.push(cellParts.join(' ').replace(/\s+/gu, ' ').trim())
    }
    if (cells.some(Boolean)) rows.push(cells.join(' | '))
  }

  return rows
}

function collectBlockLines(container: XmlNode, out: string[], deadlineAt?: number): void {
  for (const child of container.children) {
    checkDeadline(deadlineAt)
    if (SKIP_PARAGRAPH_NODES.has(child.name)) continue
    if (child.name === 'p') {
      const line = extractParagraphText(child)

      if (line) out.push(line)
    } else if (child.name === 'tbl') {
      out.push(...extractTableLines(child))
    } else if (child.name === 'sdt') {
      const content = childByName(child, 'sdtContent')

      if (content) collectBlockLines(content, out, deadlineAt)
    } else if (child.name === 'ins' || child.name === 'smartTag' || child.name === 'body') {
      collectBlockLines(child, out, deadlineAt)
    }
  }
}

export function extractDocx(
  bytes: Uint8Array,
  limits: DocLimits = DEFAULT_DOC_LIMITS,
  deadlineAt?: number,
): ExtractedDocument {
  const archive = openZipArchive(bytes, limits, deadlineAt)
  const docXml = archive.readEntryText('word/document.xml')

  if (!docXml) throw new DocExtractError('error', 'Missing word/document.xml in DOCX archive')
  const root = parseXml(docXml, deadlineAt)
  const docNode = childByName(root, 'document') ?? root
  const body = childByName(docNode, 'body') ?? docNode
  const lines: string[] = []

  collectBlockLines(body, lines, deadlineAt)
  const { segments, truncated } = chunkTextByLength(
    lines.join('\n\n'),
    4_000,
    'Section',
    limits.maxExtractedChars,
  )

  return finalizeDocument({
    kind: 'docx',
    segments,
    truncated,
    maxChars: limits.maxExtractedChars,
    emptyNote: 'The Word document has no extractable text.',
  })
}

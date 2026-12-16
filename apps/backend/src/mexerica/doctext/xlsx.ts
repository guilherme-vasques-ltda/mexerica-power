// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { finalizeDocument } from './quality'
import { DEFAULT_DOC_LIMITS, DocExtractError, checkDeadline } from './types'
import { childByName, childrenByName, parseRelationships, parseXml } from './xml'
import { openZipArchive } from './zip'

import type { DocLimits, DocSegment, ExtractedDocument } from './types'
import type { XmlNode } from './xml'

const BUILTIN_DATE_IDS = new Set([
  14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51,
  52, 53, 54, 55, 56, 57, 58,
])

function isDateFormatCode(formatCode: string): boolean {
  let out = ''
  let inQuotes = false
  let bracketDepth = 0

  for (const ch of formatCode) {
    if (ch === '"' && bracketDepth === 0) {
      inQuotes = !inQuotes
    } else if (!inQuotes && ch === '[') {
      bracketDepth++
    } else if (!inQuotes && ch === ']' && bracketDepth > 0) {
      bracketDepth--
    } else if (!inQuotes && bracketDepth === 0) {
      out += ch
    }
  }

  return /[ymdhs]/iu.test(out)
}

function excelSerialToIso(serial: number, date1904: boolean): string | null {
  if (!Number.isFinite(serial) || serial < 0 || serial > 2_958_465) return null
  const baseMs = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30)
  const wholeDays = Math.floor(serial)
  const adjustedDays = !date1904 && wholeDays < 60 ? wholeDays + 1 : wholeDays
  const frac = serial - wholeDays
  const date = new Date(baseMs + adjustedDays * 86_400_000 + Math.round(frac * 86_400_000))
  const iso = date.toISOString()

  return frac > 0.0001 ? `${iso.slice(0, 10)} ${iso.slice(11, 19)}` : iso.slice(0, 10)
}

type StylesInfo = {
  date1904: boolean
  xfIsDate: boolean[]
}

function parseStyles(stylesXml: string | null, date1904FromWorkbook: boolean): StylesInfo {
  const info: StylesInfo = { date1904: date1904FromWorkbook, xfIsDate: [] }

  if (!stylesXml) return info
  const root = parseXml(stylesXml)
  const styleSheet = childByName(root, 'styleSheet') ?? root
  const customDates = new Map<number, boolean>()
  const numFmts = childByName(styleSheet, 'numFmts')

  if (numFmts) {
    for (const fmt of childrenByName(numFmts, 'numFmt')) {
      const id = Number(fmt.attrs.numFmtId)
      const code = fmt.attrs.formatCode ?? ''

      if (Number.isInteger(id)) customDates.set(id, isDateFormatCode(code))
    }
  }
  const cellXfs = childByName(styleSheet, 'cellXfs')

  if (cellXfs) {
    for (const xf of childrenByName(cellXfs, 'xf')) {
      const fmtId = Number(xf.attrs.numFmtId ?? '-1')

      info.xfIsDate.push(BUILTIN_DATE_IDS.has(fmtId) || customDates.get(fmtId) === true)
    }
  }

  return info
}

function collectSharedText(node: XmlNode): string {
  if (node.name === 'rPh') return ''
  let out = node.name === 't' ? node.text : ''

  for (const child of node.children) out += collectSharedText(child)

  return out
}

function parseSharedStrings(xml: string | null, deadlineAt?: number): string[] {
  if (!xml) return []
  const root = parseXml(xml, deadlineAt)
  const sst = childByName(root, 'sst') ?? root

  return childrenByName(sst, 'si').map((si) => collectSharedText(si))
}

function colIndexFromRef(ref: string | undefined, fallback: number): number {
  if (!ref) return fallback
  const match = /^([A-Z]+)/u.exec(ref.toUpperCase())

  if (!match) return fallback
  let col = 0

  for (const ch of match[1]!) col = col * 26 + (ch.charCodeAt(0) - 64)

  return col - 1
}

function cellValue(cell: XmlNode, sharedStrings: string[], styles: StylesInfo): string {
  const type = cell.attrs.t ?? ''
  const vNode = childByName(cell, 'v')
  const rawVal = vNode?.text ?? ''

  if (type === 's') {
    const idx = Number(rawVal)

    return Number.isInteger(idx) && idx >= 0 && idx < sharedStrings.length
      ? sharedStrings[idx]!
      : ''
  }
  if (type === 'inlineStr') {
    const isNode = childByName(cell, 'is')

    return isNode ? collectSharedText(isNode) : ''
  }
  if (type === 'b') return rawVal === '1' || rawVal.toLowerCase() === 'true' ? 'TRUE' : 'FALSE'
  if (type === 'str' || type === 'e') return rawVal

  const styleIdx = cell.attrs.s !== undefined ? Number(cell.attrs.s) : -1

  if (rawVal && Number.isInteger(styleIdx) && styles.xfIsDate[styleIdx]) {
    const iso = excelSerialToIso(Number(rawVal), styles.date1904)

    if (iso) return iso
  }

  return rawVal
}

function splitSheetRows(name: string, rows: string[], chunkLimit = 4_000): DocSegment[] {
  if (rows.length === 0) return []
  const header = rows[0]!
  const segments: DocSegment[] = []
  let current: string[] = []
  let currentLen = 0
  let part = 1

  const flush = () => {
    if (current.length === 0) return
    const label = part === 1 ? `Sheet "${name}"` : `Sheet "${name}" (part ${String(part)})`
    const text = current.join('\n')

    segments.push({ index: part, label, text, charCount: text.length })
    part++
    current = []
    currentLen = 0
  }

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!

    if (current.length > 0 && currentLen + row.length + 1 > chunkLimit) {
      flush()
      if (header && i > 0) {
        current.push(header)
        currentLen += header.length + 1
      }
    }
    current.push(row)
    currentLen += row.length + 1
  }
  flush()

  return segments
}

function resolveSheets(archive: ReturnType<typeof openZipArchive>, deadlineAt?: number) {
  const wbXml = archive.readEntryText('xl/workbook.xml')

  if (!wbXml) throw new DocExtractError('error', 'Missing xl/workbook.xml in XLSX archive')
  const wbRoot = parseXml(wbXml, deadlineAt)
  const workbook = childByName(wbRoot, 'workbook') ?? wbRoot
  const wbPr = childByName(workbook, 'workbookPr')
  const date1904 = wbPr?.attrs.date1904 === '1' || wbPr?.attrs.date1904 === 'true'
  const rels = parseRelationships(
    archive.readEntryText('xl/_rels/workbook.xml.rels'),
    'xl/workbook.xml',
  )
  const sheetsNode = childByName(workbook, 'sheets')
  const list: { name: string; path: string }[] = []

  if (sheetsNode) {
    for (const sheet of childrenByName(sheetsNode, 'sheet')) {
      const rId = sheet.attrs['r:id'] ?? sheet.attrs.id
      const path = rId ? rels.get(rId) : undefined

      if (path) list.push({ name: sheet.attrs.name || `Sheet ${String(list.length + 1)}`, path })
    }
  }
  if (list.length === 0) {
    const fallback = archive.entryNames
      .filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/iu.test(n))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))

    fallback.forEach((path, idx) => list.push({ name: `Sheet ${String(idx + 1)}`, path }))
  }

  return { date1904, sheets: list }
}

export function extractXlsx(
  bytes: Uint8Array,
  limits: DocLimits = DEFAULT_DOC_LIMITS,
  deadlineAt?: number,
): ExtractedDocument {
  const archive = openZipArchive(bytes, limits, deadlineAt)
  const { date1904, sheets } = resolveSheets(archive, deadlineAt)
  const sharedStrings = parseSharedStrings(
    archive.readEntryText('xl/sharedStrings.xml'),
    deadlineAt,
  )
  const styles = parseStyles(archive.readEntryText('xl/styles.xml'), date1904)
  const allSegments: DocSegment[] = []
  let rowCapHit = false

  for (const sheet of sheets) {
    const sheetXml = archive.readEntryText(sheet.path)

    if (!sheetXml) continue
    const root = parseXml(sheetXml, deadlineAt)
    const worksheet = childByName(root, 'worksheet') ?? root
    const sheetData = childByName(worksheet, 'sheetData')

    if (!sheetData) continue
    const lines: string[] = []
    const rows = childrenByName(sheetData, 'row')

    if (rows.length > limits.xlsxMaxRows) rowCapHit = true
    for (const row of rows.slice(0, limits.xlsxMaxRows)) {
      checkDeadline(deadlineAt)
      const cells = childrenByName(row, 'c')
      const values: string[] = []
      let maxCol = -1
      let nextCol = 0

      for (const cell of cells) {
        const col = colIndexFromRef(cell.attrs.r, nextCol)

        nextCol = col + 1
        if (col < 0 || col >= limits.xlsxMaxCols) continue
        const val = cellValue(cell, sharedStrings, styles).replace(/\s+/gu, ' ').trim()

        values[col] = val
        if (val) maxCol = Math.max(maxCol, col)
      }
      if (maxCol < 0) continue
      const rowText = Array.from({ length: maxCol + 1 }, (_, idx) => values[idx] ?? '').join(' | ')

      if (rowText.trim()) lines.push(rowText)
    }
    allSegments.push(...splitSheetRows(sheet.name, lines))
  }

  return finalizeDocument({
    kind: 'xlsx',
    segments: allSegments,
    truncated: rowCapHit,
    partialReason: rowCapHit
      ? `Truncated sheets exceeding ${String(limits.xlsxMaxRows)} rows.`
      : undefined,
    maxChars: limits.maxExtractedChars,
    emptyNote: 'The spreadsheet has no extractable cell values.',
  })
}

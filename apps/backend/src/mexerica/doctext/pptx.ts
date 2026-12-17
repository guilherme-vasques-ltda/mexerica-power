// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { finalizeDocument } from './quality'
import { DEFAULT_DOC_LIMITS, DocExtractError, checkDeadline } from './types'
import { childByName, childrenByName, parseRelationships, parseXml, resolveZipRelPath } from './xml'
import { openZipArchive } from './zip'

import type { DocLimits, DocSegment, ExtractedDocument } from './types'
import type { XmlNode } from './xml'

const SKIP_NOTE_PH_TYPES = new Set(['sldNum', 'sldImg', 'hdr', 'ftr', 'dt'])

function extractParagraphRuns(pNode: XmlNode): string {
  const parts: string[] = []

  for (const child of pNode.children) {
    if (child.name === 'r' || child.name === 'fld') {
      const t = childByName(child, 't')

      if (t?.text) parts.push(t.text)
    } else if (child.name === 'br') {
      parts.push('\n')
    } else if (child.name === 't') {
      parts.push(child.text)
    }
  }

  return parts.join('').trim()
}

function extractTxBody(txBody: XmlNode): string[] {
  const lines: string[] = []

  for (const p of childrenByName(txBody, 'p')) {
    const line = extractParagraphRuns(p)

    if (line) lines.push(line)
  }

  return lines
}

function extractTable(tbl: XmlNode): string[] {
  const rows: string[] = []

  for (const tr of childrenByName(tbl, 'tr')) {
    const cells: string[] = []

    for (const tc of childrenByName(tr, 'tc')) {
      const txBody = childByName(tc, 'txBody')
      const text = txBody ? extractTxBody(txBody).join(' ').replace(/\s+/gu, ' ').trim() : ''

      cells.push(text)
    }
    if (cells.some(Boolean)) rows.push(cells.join(' | '))
  }

  return rows
}

function isIgnoredPlaceholder(sp: XmlNode): boolean {
  const nvSpPr = childByName(sp, 'nvSpPr')
  const nvPr = nvSpPr ? childByName(nvSpPr, 'nvPr') : undefined
  const ph = nvPr ? childByName(nvPr, 'ph') : undefined
  const type = ph?.attrs.type

  return Boolean(type && SKIP_NOTE_PH_TYPES.has(type))
}

function collectShapeTreeLines(container: XmlNode, out: string[], skipPlaceholders: boolean): void {
  for (const child of container.children) {
    if (child.name === 'sp') {
      if (skipPlaceholders && isIgnoredPlaceholder(child)) continue
      const txBody = childByName(child, 'txBody')

      if (txBody) out.push(...extractTxBody(txBody))
    } else if (child.name === 'grpSp') {
      collectShapeTreeLines(child, out, skipPlaceholders)
    } else if (child.name === 'graphicFrame') {
      const graphic = childByName(child, 'graphic')
      const graphicData = graphic ? childByName(graphic, 'graphicData') : undefined
      const tbl = graphicData ? childByName(graphicData, 'tbl') : undefined

      if (tbl) out.push(...extractTable(tbl))
    }
  }
}

function slidePathsInOrder(
  archive: ReturnType<typeof openZipArchive>,
  deadlineAt?: number,
): string[] {
  const presXml = archive.readEntryText('ppt/presentation.xml')

  if (!presXml) throw new DocExtractError('error', 'Missing ppt/presentation.xml in PPTX archive')
  const root = parseXml(presXml, deadlineAt)
  const pres = childByName(root, 'presentation') ?? root
  const rels = parseRelationships(
    archive.readEntryText('ppt/_rels/presentation.xml.rels'),
    'ppt/presentation.xml',
  )
  const sldIdLst = childByName(pres, 'sldIdLst')
  const ordered: string[] = []

  if (sldIdLst) {
    for (const sldId of childrenByName(sldIdLst, 'sldId')) {
      const rId = sldId.attrs['r:id'] ?? sldId.attrs.id
      const target = rId ? rels.get(rId) : undefined

      if (target) ordered.push(target)
    }
  }
  if (ordered.length > 0) return ordered

  return archive.entryNames
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/iu.test(name))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
}

function findNotesPath(
  archive: ReturnType<typeof openZipArchive>,
  slidePath: string,
): string | null {
  const slash = slidePath.lastIndexOf('/')
  const dir = slash >= 0 ? slidePath.slice(0, slash) : ''
  const file = slash >= 0 ? slidePath.slice(slash + 1) : slidePath
  const relsPath = dir ? `${dir}/_rels/${file}.rels` : `_rels/${file}.rels`
  const relsXml = archive.readEntryText(relsPath)

  if (!relsXml) return null
  const root = parseXml(relsXml)
  const relsNode = childByName(root, 'Relationships') ?? root

  for (const rel of childrenByName(relsNode, 'Relationship')) {
    const type = rel.attrs.Type ?? ''
    const target = rel.attrs.Target ?? ''

    if (type.endsWith('/notesSlide') || /notesSlide\d*\.xml$/iu.test(target)) {
      return resolveZipRelPath(slidePath, target)
    }
  }

  return null
}

function extractSlideText(
  archive: ReturnType<typeof openZipArchive>,
  slidePath: string,
  deadlineAt?: number,
): string {
  const xml = archive.readEntryText(slidePath)

  if (!xml) return ''
  const root = parseXml(xml, deadlineAt)
  const sld = childByName(root, 'sld') ?? root
  const cSld = childByName(sld, 'cSld')
  const spTree = cSld ? childByName(cSld, 'spTree') : undefined
  const lines: string[] = []

  if (spTree) collectShapeTreeLines(spTree, lines, false)
  const notesPath = findNotesPath(archive, slidePath)

  if (notesPath) {
    const notesXml = archive.readEntryText(notesPath)

    if (notesXml) {
      const notesRoot = parseXml(notesXml, deadlineAt)
      const notes = childByName(notesRoot, 'notes') ?? notesRoot
      const notesCSld = childByName(notes, 'cSld')
      const notesSpTree = notesCSld ? childByName(notesCSld, 'spTree') : undefined
      const noteLines: string[] = []

      if (notesSpTree) collectShapeTreeLines(notesSpTree, noteLines, true)
      if (noteLines.length > 0) lines.push(`[Speaker Notes]\n${noteLines.join('\n')}`)
    }
  }

  return lines.join('\n')
}

export function extractPptx(
  bytes: Uint8Array,
  limits: DocLimits = DEFAULT_DOC_LIMITS,
  deadlineAt?: number,
): ExtractedDocument {
  const archive = openZipArchive(bytes, limits, deadlineAt)
  const slidePaths = slidePathsInOrder(archive, deadlineAt)
  const segments: DocSegment[] = []

  slidePaths.forEach((slidePath, idx) => {
    checkDeadline(deadlineAt)
    const text = extractSlideText(archive, slidePath, deadlineAt)

    if (!text.trim()) return
    segments.push({
      index: idx + 1,
      label: `Slide ${String(idx + 1)}`,
      text,
      charCount: text.length,
    })
  })

  return finalizeDocument({
    kind: 'pptx',
    segments,
    maxChars: limits.maxExtractedChars,
    emptyNote: 'The presentation has no extractable slide text.',
  })
}

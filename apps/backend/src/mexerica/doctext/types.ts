// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

export type DocKind = 'pdf' | 'docx' | 'xlsx' | 'pptx' | 'csv' | 'html' | 'text' | 'legacy'

export type DocStatus =
  'ok' | 'partial' | 'empty' | 'garbled' | 'encrypted' | 'unsupported' | 'error'

export type DocSegment = {
  index: number
  label: string
  text: string
  charCount: number
}

export type ExtractedDocument = {
  kind: DocKind
  status: DocStatus
  note: string
  segments: DocSegment[]
  totalChars: number
  truncated: boolean
}

export type DocLimits = {
  maxInputBytes: number
  maxExtractedChars: number
  pdfMaxPages: number
  pdfMaxStreamBytes: number
  pdfMaxTotalStreamBytes: number
  zipMaxEntries: number
  zipMaxEntryBytes: number
  zipMaxTotalBytes: number
  zipMaxRatio: number
  xlsxMaxRows: number
  xlsxMaxCols: number
  timeoutMs: number
}

export const DEFAULT_DOC_LIMITS: DocLimits = {
  maxInputBytes: 25 * 1024 * 1024,
  maxExtractedChars: 1_000_000,
  pdfMaxPages: 500,
  pdfMaxStreamBytes: 20 * 1024 * 1024,
  pdfMaxTotalStreamBytes: 64 * 1024 * 1024,
  zipMaxEntries: 20_000,
  zipMaxEntryBytes: 40 * 1024 * 1024,
  zipMaxTotalBytes: 150 * 1024 * 1024,
  zipMaxRatio: 100,
  xlsxMaxRows: 20_000,
  xlsxMaxCols: 16_384,
  timeoutMs: 30_000,
}

export type DocSummary = {
  docId: string
  ref: string
  groupId?: string
  itemId?: string
  fileName: string
  byteSize: number
  kind: DocKind
  status: DocStatus
  note: string
  segmentCount: number
  totalChars: number
  previewText?: string
  segments?: readonly Pick<DocSegment, 'index' | 'label' | 'charCount'>[]
}

export type DocReadResult = {
  docId: string
  fileName: string
  kind: DocKind
  status: DocStatus
  note: string
  segment: number
  segmentCount: number
  nextSegment: number | null
  text: string
}

export type DocSearchMatch = {
  segmentIndex: number
  label: string
  snippet: string
}

export type DocSearchResult = {
  docId: string
  fileName: string
  kind: DocKind
  status: DocStatus
  note: string
  query: string
  totalMatches: number
  matches: DocSearchMatch[]
}

export type StoredDocRecord<Id = string> = {
  _id: Id
  teamId: string
  docHash: string
  groupId?: string
  itemId?: string
  sessionId?: string
  fileName: string
  byteSize: number
  kind: DocKind
  status: DocStatus
  note: string
  segments: DocSegment[]
  segmentCount: number
  totalChars: number
  createdAt: Date
  expiresAt: Date
}

export type IndexableDocumentText = {
  docId: string
  teamId: string
  groupId?: string
  itemId?: string
  sessionId?: string
  fileName: string
  kind: DocKind
  status: DocStatus
  totalChars: number
  fullText: string
  segments: readonly Pick<DocSegment, 'index' | 'label' | 'charCount'>[]
}

export class DocExtractError extends Error {
  readonly code: DocStatus

  constructor(code: DocStatus, message: string) {
    super(message)
    this.name = 'DocExtractError'
    this.code = code
  }
}

export function checkDeadline(deadlineAt?: number): void {
  if (deadlineAt !== undefined && Date.now() > deadlineAt) {
    throw new DocExtractError('error', 'Document extraction timed out')
  }
}

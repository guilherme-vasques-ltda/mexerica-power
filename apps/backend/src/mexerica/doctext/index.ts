// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

export {
  FRESH_USER_TURNS,
  INLINE_SINGLE_MAX_CHARS,
  INLINE_TURN_TOTAL_CHARS,
  LONG_DOC_HEAD_CHARS,
  READ_MAX_CHARS,
  formatDocumentsForTurn,
  neutralizeDocText,
} from './context'
export { extractDocumentText, extractDocumentTextSafe } from './extract'
export { normalizeCjkRadicals, normalizeExtractedText } from './normalize'
export { detectGarbledText } from './quality'
export { sniffDocumentKind } from './sniff'
export { setupDocTextIndexes } from './indexes'
export { readDocumentPage, searchDocumentSegments } from './store'
export {
  getDocumentFullTextForIndex,
  getDocumentSummary,
  listSessionDocumentIds,
} from './store-index'
export { docTextToolModule, executeReadDocument } from './tool'
export {
  extractInboundDocuments,
  extractTransferParts,
  prepareTurnDocuments,
  renderInboundDocumentsNote,
  resolveChannelDocuments,
} from './turn-attachments'
export { DEFAULT_DOC_LIMITS, DocExtractError } from './types'

export type { TurnDocumentContext } from './context'
export type { ExtractOptions } from './extract'
export type { DocAccessScope, DocTextStoreDeps } from './store'
export type { ChannelDocumentSummary, InboundDocContext, InboundDocInput } from './turn-attachments'
export type {
  DocKind,
  DocLimits,
  DocReadResult,
  DocSearchMatch,
  DocSearchResult,
  DocSegment,
  DocStatus,
  DocSummary,
  ExtractedDocument,
  IndexableDocumentText,
  StoredDocRecord,
} from './types'

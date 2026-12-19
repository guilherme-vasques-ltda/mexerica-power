/**
 * Hard limits for Mexerica chat UI blocks.
 * Shared across server validation, client validation, and JSON Schema export.
 */

export const CATALOG_VERSION = 1

export const MAX_BLOCK_BYTES = 64 * 1024
export const MAX_BLOCKS_PER_MESSAGE = 10
export const MAX_FALLBACK_LENGTH = 8000

export const MAX_TITLE_LENGTH = 120
export const MAX_SUBTITLE_LENGTH = 500
export const MAX_DESCRIPTION_LENGTH = 500
export const MAX_BODY_LENGTH = 500
export const MAX_LINK_LABEL_LENGTH = 80
export const MAX_URL_LENGTH = 2048

export const MAX_INFO_CARD_STATS = 6
export const MAX_STAT_VALUE_LENGTH = 80
export const MAX_STAT_UNIT_LENGTH = 24
export const MAX_STAT_DELTA_LENGTH = 32

export const MAX_TABLE_COLUMNS = 20
export const MAX_TABLE_ROWS = 500
export const MAX_TABLE_COLUMN_KEY_LENGTH = 64
export const MAX_TABLE_CELL_STRING_LENGTH = 500
export const TABLE_MARKDOWN_PREVIEW_ROWS = 20

export const MAX_SOURCES_ITEMS = 20
export const MAX_SOURCE_DOMAIN_LENGTH = 120
export const MAX_SOURCE_FILE_NAME_LENGTH = 200
export const MAX_SOURCE_SNIPPET_LENGTH = 300

export const MAX_EVIDENCE_SOURCES = 20
export const MAX_EVIDENCE_CLAIMS = 20
export const MAX_EVIDENCE_REFS_PER_CLAIM = 10
export const MAX_EVIDENCE_GAPS = 12
export const MAX_EVIDENCE_ID_LENGTH = 64
export const MAX_EVIDENCE_REF_ID_LENGTH = 128
export const MAX_EVIDENCE_TEXT_LENGTH = 300
export const MAX_EVIDENCE_NOTE_LENGTH = 300
export const MAX_EVIDENCE_GAP_TEXT_LENGTH = 200
export const MAX_EVIDENCE_DATE_LENGTH = 64

export const MAX_MAP_PINS = 50
export const MAX_MAP_PIN_LABEL_LENGTH = 60
/** The longest map image (a `data:` URL) the server sends and the apps accept. */
export const MAX_MAP_IMAGE_LENGTH = 4_000_000

export const CATALOG_LIMITS = Object.freeze({
  catalogVersion: CATALOG_VERSION,
  maxBlockBytes: MAX_BLOCK_BYTES,
  maxBlocksPerMessage: MAX_BLOCKS_PER_MESSAGE,
  maxFallbackLength: MAX_FALLBACK_LENGTH,
  maxTitleLength: MAX_TITLE_LENGTH,
  maxDescriptionLength: MAX_DESCRIPTION_LENGTH,
  maxTableRows: MAX_TABLE_ROWS,
  maxTableColumns: MAX_TABLE_COLUMNS,
  maxUrlLength: MAX_URL_LENGTH,
})

const utf8Encoder = new TextEncoder()

export function utf8ByteLength(text) {
  return utf8Encoder.encode(text).byteLength
}

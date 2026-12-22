import {
  CALLOUT_LIMITS,
  CALLOUT_TONES,
  calloutBlockSpec,
  calloutLinkSchema,
  calloutPropsSchema,
  calloutToMarkdown,
} from './blocks/callout.mjs'
import {
  DATA_TABLE_ALIGNMENTS,
  DATA_TABLE_COLUMN_TYPES,
  DATA_TABLE_LIMITS,
  dataTableBlockSpec,
  dataTableCellSchema,
  dataTableColumnSchema,
  dataTableLinkCellSchema,
  dataTablePropsSchema,
  dataTableRowSchema,
  dataTableToMarkdown,
} from './blocks/data-table.mjs'
import {
  DELTA_DIRECTIONS,
  DELTA_GOOD_DIRECTIONS,
  INFO_CARD_LIMITS,
  infoCardBlockSpec,
  infoCardDeltaSchema,
  infoCardPropsSchema,
  infoCardStatSchema,
  infoCardToMarkdown,
} from './blocks/info-card.mjs'
import {
  LINK_PREVIEW_LIMITS,
  linkPreviewBlockSpec,
  linkPreviewPropsSchema,
  linkPreviewToMarkdown,
} from './blocks/link-preview.mjs'
import {
  fitMapView,
  MAP_LIMITS,
  MAP_MAX_ZOOM,
  MAP_MIN_ZOOM,
  MAP_SIZE,
  mapBlockSpec,
  mapPinSchema,
  mapPropsSchema,
  mapToMarkdown,
  openStreetMapUrl,
  projectToWorld,
} from './blocks/map.mjs'
import {
  MESSAGE_DRAFT_LIMITS,
  messageDraftBlockSpec,
  messageDraftPropsSchema,
  messageDraftToMarkdown,
} from './blocks/message-draft.mjs'
import {
  SOURCES_LIMITS,
  sourceFileRefSchema,
  sourceItemSchema,
  sourcesBlockSpec,
  sourcesPropsSchema,
  sourcesToMarkdown,
} from './blocks/sources.mjs'
import {
  sortStatusItems,
  STATUS_LIST_LIMITS,
  STATUS_LIST_STATUSES,
  statusListBlockSpec,
  statusListItemSchema,
  statusListPropsSchema,
  statusListToMarkdown,
} from './blocks/status-list.mjs'
import { createBlockDefinition, createCatalog, formatBlockId, parseBlockId } from './registry.mjs'

export * from './limits.mjs'
export * from './url.mjs'
export {
  CALLOUT_LIMITS,
  CALLOUT_TONES,
  calloutBlockSpec,
  calloutLinkSchema,
  calloutPropsSchema,
  calloutToMarkdown,
  DATA_TABLE_ALIGNMENTS,
  DATA_TABLE_COLUMN_TYPES,
  DATA_TABLE_LIMITS,
  dataTableBlockSpec,
  dataTableCellSchema,
  dataTableColumnSchema,
  dataTableLinkCellSchema,
  dataTablePropsSchema,
  dataTableRowSchema,
  dataTableToMarkdown,
  DELTA_DIRECTIONS,
  DELTA_GOOD_DIRECTIONS,
  INFO_CARD_LIMITS,
  infoCardBlockSpec,
  infoCardDeltaSchema,
  infoCardPropsSchema,
  infoCardStatSchema,
  infoCardToMarkdown,
  LINK_PREVIEW_LIMITS,
  linkPreviewBlockSpec,
  linkPreviewPropsSchema,
  linkPreviewToMarkdown,
  fitMapView,
  MAP_LIMITS,
  MAP_MAX_ZOOM,
  MAP_MIN_ZOOM,
  MAP_SIZE,
  mapBlockSpec,
  mapPinSchema,
  mapPropsSchema,
  mapToMarkdown,
  openStreetMapUrl,
  projectToWorld,
  SOURCES_LIMITS,
  sourceFileRefSchema,
  sourceItemSchema,
  sourcesBlockSpec,
  sourcesPropsSchema,
  sourcesToMarkdown,
  MESSAGE_DRAFT_LIMITS,
  messageDraftBlockSpec,
  messageDraftPropsSchema,
  messageDraftToMarkdown,
  sortStatusItems,
  STATUS_LIST_LIMITS,
  STATUS_LIST_STATUSES,
  statusListBlockSpec,
  statusListItemSchema,
  statusListPropsSchema,
  statusListToMarkdown,
  createBlockDefinition,
  createCatalog,
  formatBlockId,
  parseBlockId,
}

export const BUILTIN_BLOCK_SPECS = Object.freeze([
  calloutBlockSpec,
  infoCardBlockSpec,
  dataTableBlockSpec,
  sourcesBlockSpec,
  linkPreviewBlockSpec,
  mapBlockSpec,
  messageDraftBlockSpec,
  statusListBlockSpec,
])

export const CATALOG = createCatalog(BUILTIN_BLOCK_SPECS)
export const CATALOG_IDS = CATALOG.ids
export const CATALOG_TYPES = CATALOG.types

export const getBlockDefinition = CATALOG.getDefinition
export const filterCatalogIds = CATALOG.filterCatalogIds
export const buildEnvelopeSchema = CATALOG.buildEnvelopeSchema
export const parseBlock = CATALOG.parseBlock
export const parseBlocks = CATALOG.parseBlocks
export const toMarkdown = CATALOG.toMarkdown
export const fallbackOf = CATALOG.fallbackOf

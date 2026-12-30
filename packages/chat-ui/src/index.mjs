import { calloutBlockSpec } from './blocks/callout.mjs'
import { dataTableBlockSpec } from './blocks/data-table.mjs'
import { infoCardBlockSpec } from './blocks/info-card.mjs'
import { linkPreviewBlockSpec } from './blocks/link-preview.mjs'
import {
  fitMapView,
  MAP_MAX_ZOOM,
  MAP_MIN_ZOOM,
  MAP_SIZE,
  mapBlockSpec,
  mapPinSchema,
  openStreetMapUrl,
  projectToWorld,
} from './blocks/map.mjs'
import { messageDraftBlockSpec } from './blocks/message-draft.mjs'
import {
  calculateEstimate,
  taskBoardBlockSpec,
  layoutPlanBlockSpec,
  quantityEstimateBlockSpec,
} from './blocks/planning.mjs'
import { sourcesBlockSpec } from './blocks/sources.mjs'
import {
  sortStatusItems,
  STATUS_LIST_STATUSES,
  statusListBlockSpec,
} from './blocks/status-list.mjs'
import { createBlockDefinition, createCatalog, formatBlockId } from './registry.mjs'

export * from './limits.mjs'
export * from './url.mjs'
export {
  calloutBlockSpec,
  dataTableBlockSpec,
  infoCardBlockSpec,
  linkPreviewBlockSpec,
  fitMapView,
  MAP_MAX_ZOOM,
  MAP_MIN_ZOOM,
  MAP_SIZE,
  mapBlockSpec,
  mapPinSchema,
  openStreetMapUrl,
  projectToWorld,
  sourcesBlockSpec,
  messageDraftBlockSpec,
  sortStatusItems,
  STATUS_LIST_STATUSES,
  statusListBlockSpec,
  taskBoardBlockSpec,
  layoutPlanBlockSpec,
  quantityEstimateBlockSpec,
  calculateEstimate,
  createBlockDefinition,
  createCatalog,
  formatBlockId,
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
  taskBoardBlockSpec,
  layoutPlanBlockSpec,
  quantityEstimateBlockSpec,
])

export const CATALOG = createCatalog(BUILTIN_BLOCK_SPECS)
export const CATALOG_IDS = CATALOG.ids

export const getBlockDefinition = CATALOG.getDefinition
export const filterCatalogIds = CATALOG.filterCatalogIds
export const parseBlock = CATALOG.parseBlock
export const toMarkdown = CATALOG.toMarkdown
export const fallbackOf = CATALOG.fallbackOf
export { replyPreview } from './reply-preview.mjs'

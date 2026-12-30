import type { z } from 'zod'

export const CATALOG_VERSION: 1
export const MAX_BLOCK_BYTES: number
export const MAX_BLOCKS_PER_MESSAGE: number
export const MAX_FALLBACK_LENGTH: number
export const MAX_TITLE_LENGTH: number
export const MAX_SUBTITLE_LENGTH: number
export const MAX_DESCRIPTION_LENGTH: number
export const MAX_BODY_LENGTH: number
export const MAX_LINK_LABEL_LENGTH: number
export const MAX_URL_LENGTH: number
export const MAX_INFO_CARD_STATS: number
export const MAX_STAT_VALUE_LENGTH: number
export const MAX_STAT_UNIT_LENGTH: number
export const MAX_STAT_DELTA_LENGTH: number
export const MAX_TABLE_COLUMNS: number
export const MAX_TABLE_ROWS: number
export const MAX_TABLE_COLUMN_KEY_LENGTH: number
export const MAX_TABLE_CELL_STRING_LENGTH: number
export const TABLE_MARKDOWN_PREVIEW_ROWS: number
export const MAX_SOURCES_ITEMS: number
export const MAX_SOURCE_DOMAIN_LENGTH: number
export const MAX_SOURCE_FILE_NAME_LENGTH: number
export const MAX_SOURCE_SNIPPET_LENGTH: number
export const MAX_MAP_PINS: number
export const MAX_MAP_PIN_LABEL_LENGTH: number
export const MAX_MAP_IMAGE_LENGTH: number
export const MAX_DRAFT_RECIPIENT_LENGTH: number
export const MAX_DRAFT_SUBJECT_LENGTH: number
export const MAX_DRAFT_BODY_LENGTH: number
export const MAX_STATUS_ITEMS: number
export const MAX_STATUS_LABEL_LENGTH: number
export const MAX_STATUS_DETAIL_LENGTH: number

export const CATALOG_LIMITS: Readonly<{
  catalogVersion: number
  maxBlockBytes: number
  maxBlocksPerMessage: number
  maxFallbackLength: number
  maxTitleLength: number
  maxDescriptionLength: number
  maxTableRows: number
  maxTableColumns: number
  maxUrlLength: number
}>

export function utf8ByteLength(text: string): number

export function isSafeUrl(raw: unknown, options?: { allowMailto?: boolean }): raw is string
export function isSafeHttpsUrl(raw: unknown): raw is string
export function isIsoDateOrDateTime(raw: unknown): raw is string

export const safeUrlSchema: z.ZodString
export const safeHttpsUrlSchema: z.ZodString
export const isoDateOrDateTimeSchema: z.ZodString

export type CalloutTone = 'note' | 'tip' | 'important' | 'warning' | 'caution' | 'success'

export interface CalloutLink {
  label: string
  url: string
}

export interface CalloutProps {
  tone: CalloutTone
  title?: string
  body: string
  link?: CalloutLink
}

export interface CalloutBlock {
  v: 1
  type: 'callout'
  props: CalloutProps
  fallback?: string
}

export const calloutBlockSpec: BlockSpec<'callout', CalloutProps>

export type DeltaDirection = 'up' | 'down' | 'flat'
export type DeltaGoodDirection = 'up' | 'down'

export interface InfoCardDelta {
  value: string
  direction: DeltaDirection
  good?: DeltaGoodDirection
}

export interface InfoCardStat {
  label: string
  value: number | string
  unit?: string
  delta?: InfoCardDelta
}

export interface InfoCardProps {
  title: string
  subtitle?: string
  stats: InfoCardStat[]
  source?: string
  asOf?: string
}

export interface InfoCardBlock {
  v: 1
  type: 'info-card'
  props: InfoCardProps
  fallback?: string
}

export const infoCardBlockSpec: BlockSpec<'info-card', InfoCardProps>

export type DataTableColumnType = 'text' | 'number' | 'currency' | 'percent' | 'date' | 'link'
export type DataTableAlignment = 'left' | 'center' | 'right'

export interface DataTableLinkCell {
  label: string
  url: string
}

export type DataTableCell = string | number | boolean | null | DataTableLinkCell

export interface DataTableColumn {
  key: string
  label: string
  type: DataTableColumnType
  align?: DataTableAlignment
}

export type DataTableRow = Record<string, DataTableCell>

export interface DataTableProps {
  title?: string
  columns: DataTableColumn[]
  rows: DataTableRow[]
  currency?: string
  caption?: string
}

export interface DataTableBlock {
  v: 1
  type: 'data-table'
  props: DataTableProps
  fallback?: string
}

export const dataTableBlockSpec: BlockSpec<'data-table', DataTableProps>

export interface SourceFileRef {
  name: string
  page?: number
}

export interface SourceItem {
  id: number
  title: string
  url?: string
  domain?: string
  fileRef?: SourceFileRef
  snippet?: string
}

export interface SourcesProps {
  title?: string
  items: SourceItem[]
}

export interface SourcesBlock {
  v: 1
  type: 'sources'
  props: SourcesProps
  fallback?: string
}

export const sourcesBlockSpec: BlockSpec<'sources', SourcesProps>

export interface LinkPreviewProps {
  url: string
  title?: string
  description?: string
}

export interface LinkPreviewBlock {
  v: 1
  type: 'link-preview'
  props: LinkPreviewProps
  fallback?: string
}

export const linkPreviewBlockSpec: BlockSpec<'link-preview', LinkPreviewProps>

export interface MapPin {
  lat: number
  lng: number
  label: string
}

export interface MapProps {
  pins: MapPin[]
  zoom?: number
  title?: string
}

export interface MapBlock {
  v: 1
  type: 'map'
  props: MapProps
  fallback?: string
}

export interface MapView {
  lat: number
  lng: number
  zoom: number
}

export const mapPinSchema: z.ZodType<MapPin>
export const MAP_SIZE: Readonly<{ width: number; height: number; padding: number }>
export const MAP_MIN_ZOOM: number
export const MAP_MAX_ZOOM: number
export function projectToWorld(lat: number, lng: number, zoom: number): { x: number; y: number }
export function fitMapView(pins: readonly MapPin[], zoom?: number): MapView
export function openStreetMapUrl(view: MapView, marker?: boolean): string
export const mapBlockSpec: BlockSpec<'map', MapProps>

export interface MessageDraftProps {
  to?: string
  subject?: string
  body: string
}

export interface MessageDraftBlock {
  v: 1
  type: 'message-draft'
  props: MessageDraftProps
  fallback?: string
}

export const messageDraftBlockSpec: BlockSpec<'message-draft', MessageDraftProps>

export type StatusListStatus = 'failed' | 'waiting' | 'done'

export interface StatusListItem {
  label: string
  status: StatusListStatus
  detail?: string
}

export interface StatusListProps {
  title: string
  items: StatusListItem[]
}

export interface StatusListBlock {
  v: 1
  type: 'status-list'
  props: StatusListProps
  fallback?: string
}

/** In the order a list shows them: problems first. */
export const STATUS_LIST_STATUSES: readonly StatusListStatus[]
export function sortStatusItems(items: readonly StatusListItem[]): StatusListItem[]
export const statusListBlockSpec: BlockSpec<'status-list', StatusListProps>

export type TaskBoardBlock = BlockEnvelope<
  'task-board',
  {
    title: string
    columns: { label: string; tasks: { label: string; owner?: string }[] }[]
  }
>
export type LayoutPlanBlock = BlockEnvelope<
  'layout-plan',
  {
    title: string
    columns: number
    places: {
      label: string
      symbol?:
        | 'store'
        | 'fruit'
        | 'bread'
        | 'flowers'
        | 'coffee'
        | 'dairy'
        | 'honey'
        | 'seat'
        | 'tree'
        | 'door'
    }[]
  }
>
export type QuantityEstimateBlock = BlockEnvelope<
  'quantity-estimate',
  {
    title: string
    quantityLabel: string
    groupLabel: string
    extraLabel: string
    resultLabel: string
    quantity: number
    perUnit: number
    extraPercent: number
    unitPrice: number
    currency: string
  }
>
export function calculateEstimate(props: QuantityEstimateBlock['props']): {
  units: number
  total: number
}
export const taskBoardBlockSpec: BlockSpec<'task-board', TaskBoardBlock['props']>
export const layoutPlanBlockSpec: BlockSpec<'layout-plan', LayoutPlanBlock['props']>
export const quantityEstimateBlockSpec: BlockSpec<
  'quantity-estimate',
  QuantityEstimateBlock['props']
>

export type ChatUiBlock =
  | CalloutBlock
  | InfoCardBlock
  | DataTableBlock
  | SourcesBlock
  | LinkPreviewBlock
  | MapBlock
  | MessageDraftBlock
  | StatusListBlock
  | TaskBoardBlock
  | LayoutPlanBlock
  | QuantityEstimateBlock
export type ChatUiBlockType = ChatUiBlock['type']
export type ChatUiCatalogId =
  | 'callout@1'
  | 'info-card@1'
  | 'data-table@1'
  | 'sources@1'
  | 'link-preview@1'
  | 'map@1'
  | 'message-draft@1'
  | 'status-list@1'
  | 'task-board@1'
  | 'layout-plan@1'
  | 'quantity-estimate@1'

export interface BlockEnvelope<TType extends string = string, TProps = unknown> {
  v: 1
  type: TType
  props: TProps
  fallback?: string
}

export interface BlockSpec<TType extends string = string, TProps = unknown> {
  readonly type: TType
  readonly version: number
  readonly schema: z.ZodType<TProps>
  readonly toMarkdown: (block: BlockEnvelope<TType, TProps>) => string
  readonly limits?: Readonly<Record<string, number>>
  /** The fallback is always `toMarkdown`: the Bot's own could say something the card does not. */
  readonly generatedFallbackOnly?: boolean
}

export interface BlockDefinition<TType extends string = string, TProps = unknown> extends BlockSpec<
  TType,
  TProps
> {
  readonly id: `${TType}@${number}`
  readonly envelopeSchema: z.ZodType<BlockEnvelope<TType, TProps>>
  readonly limits: Readonly<Record<string, number>>
  readonly generatedFallbackOnly: boolean
}

export interface ParseBlockOptions {
  allowedIds?: readonly string[]
}

export type ParseBlockResult<TBlock = ChatUiBlock> =
  { ok: true; block: TBlock } | { ok: false; reason: string }

export interface Catalog<TBlock extends BlockEnvelope = ChatUiBlock> {
  readonly version: 1
  readonly definitions: readonly BlockDefinition[]
  readonly ids: readonly string[]
  getDefinition(typeOrId: string): BlockDefinition | undefined
  filterCatalogIds(raw: unknown): string[]
  parseBlock(input: unknown, options?: ParseBlockOptions): ParseBlockResult<TBlock>
  toMarkdown(block: TBlock): string
  fallbackOf(block: TBlock): string
}

export function formatBlockId(type: string, version: number): string
export function createBlockDefinition<TType extends string, TProps>(
  spec: BlockSpec<TType, TProps>,
): BlockDefinition<TType, TProps>
export function createCatalog<TBlock extends BlockEnvelope = BlockEnvelope>(
  specs: readonly (BlockSpec | BlockDefinition)[],
): Catalog<TBlock>

export const BUILTIN_BLOCK_SPECS: readonly [
  typeof calloutBlockSpec,
  typeof infoCardBlockSpec,
  typeof dataTableBlockSpec,
  typeof sourcesBlockSpec,
  typeof linkPreviewBlockSpec,
  typeof mapBlockSpec,
  typeof messageDraftBlockSpec,
  typeof statusListBlockSpec,
  typeof taskBoardBlockSpec,
  typeof layoutPlanBlockSpec,
  typeof quantityEstimateBlockSpec,
]

export const CATALOG: Catalog<ChatUiBlock>
export const CATALOG_IDS: readonly ChatUiCatalogId[]

export function getBlockDefinition(typeOrId: string): BlockDefinition | undefined
export function filterCatalogIds(raw: unknown): ChatUiCatalogId[]
export function parseBlock(
  input: unknown,
  options?: ParseBlockOptions,
): ParseBlockResult<ChatUiBlock>
export function toMarkdown(block: ChatUiBlock): string
export function fallbackOf(block: ChatUiBlock): string
export function replyPreview(body: string): string

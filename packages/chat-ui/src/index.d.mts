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

export const safeUrlSchema: z.ZodEffects<z.ZodString, string, string>
export const safeHttpsUrlSchema: z.ZodEffects<z.ZodString, string, string>
export const isoDateOrDateTimeSchema: z.ZodEffects<z.ZodString, string, string>

export type CalloutTone = 'note' | 'tip' | 'important' | 'warning' | 'caution' | 'success'
export const CALLOUT_TONES: readonly CalloutTone[]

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

export const calloutLinkSchema: z.ZodType<CalloutLink>
export const calloutPropsSchema: z.ZodType<CalloutProps>
export const CALLOUT_LIMITS: Readonly<Record<string, number>>
export function calloutToMarkdown(block: CalloutBlock): string
export const calloutBlockSpec: BlockSpec<'callout', CalloutProps>

export type DeltaDirection = 'up' | 'down' | 'flat'
export type DeltaGoodDirection = 'up' | 'down'
export const DELTA_DIRECTIONS: readonly DeltaDirection[]
export const DELTA_GOOD_DIRECTIONS: readonly DeltaGoodDirection[]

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

export const infoCardDeltaSchema: z.ZodType<InfoCardDelta>
export const infoCardStatSchema: z.ZodType<InfoCardStat>
export const infoCardPropsSchema: z.ZodType<InfoCardProps>
export const INFO_CARD_LIMITS: Readonly<Record<string, number>>
export function infoCardToMarkdown(block: InfoCardBlock): string
export const infoCardBlockSpec: BlockSpec<'info-card', InfoCardProps>

export type DataTableColumnType = 'text' | 'number' | 'currency' | 'percent' | 'date' | 'link'
export type DataTableAlignment = 'left' | 'center' | 'right'
export const DATA_TABLE_COLUMN_TYPES: readonly DataTableColumnType[]
export const DATA_TABLE_ALIGNMENTS: readonly DataTableAlignment[]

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

export const dataTableLinkCellSchema: z.ZodType<DataTableLinkCell>
export const dataTableCellSchema: z.ZodType<DataTableCell>
export const dataTableColumnSchema: z.ZodType<DataTableColumn>
export const dataTableRowSchema: z.ZodType<DataTableRow>
export const dataTablePropsSchema: z.ZodType<DataTableProps>
export const DATA_TABLE_LIMITS: Readonly<Record<string, number>>
export function dataTableToMarkdown(block: DataTableBlock): string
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

export const sourceFileRefSchema: z.ZodType<SourceFileRef>
export const sourceItemSchema: z.ZodType<SourceItem>
export const sourcesPropsSchema: z.ZodType<SourcesProps>
export const SOURCES_LIMITS: Readonly<Record<string, number>>
export function sourcesToMarkdown(block: SourcesBlock): string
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

export const linkPreviewPropsSchema: z.ZodType<LinkPreviewProps>
export const LINK_PREVIEW_LIMITS: Readonly<Record<string, number>>
export function linkPreviewToMarkdown(block: LinkPreviewBlock): string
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
export const mapPropsSchema: z.ZodType<MapProps>
export const MAP_LIMITS: Readonly<Record<string, number>>
export const MAP_SIZE: Readonly<{ width: number; height: number; padding: number }>
export const MAP_MIN_ZOOM: number
export const MAP_MAX_ZOOM: number
export function projectToWorld(lat: number, lng: number, zoom: number): { x: number; y: number }
export function fitMapView(pins: readonly MapPin[], zoom?: number): MapView
export function openStreetMapUrl(view: MapView, marker?: boolean): string
export function mapToMarkdown(block: MapBlock): string
export const mapBlockSpec: BlockSpec<'map', MapProps>

export type EvidenceMode = 'check' | 'compare'
export type EvidenceConflictPolicy = 'contested' | 'abstain'
export type EvidenceSourceKind = 'wiki' | 'notebook' | 'project' | 'document' | 'web' | 'quoted'
export type EvidenceRelation = 'supports' | 'contradicts' | 'qualifies'
export type EvidenceDecision = 'supported' | 'refuted' | 'contested' | 'conditional' | 'unknown'
export type EvidenceGapReason =
  | 'no-evidence'
  | 'need-two-sources'
  | 'expired'
  | 'low-authority'
  | 'conflict'
  | 'unverified-source'

export interface EvidenceSource {
  id: number
  refId?: string
  title: string
  kind: EvidenceSourceKind
  quoted?: boolean
  expiresAt?: string
  excerpt?: string
}

export interface EvidenceRef {
  sourceId: number
  relation: EvidenceRelation
}

export interface EvidenceClaim {
  id: string
  text: string
  required?: boolean
  decision?: EvidenceDecision
  note?: string
  evidence: EvidenceRef[]
}

export interface EvidenceGap {
  text: string
  reason: EvidenceGapReason
}

export interface EvidenceCheckProps {
  title?: string
  mode: EvidenceMode
  asOf?: string
  onConflict: EvidenceConflictPolicy
  sources: EvidenceSource[]
  claims: EvidenceClaim[]
  overall?: EvidenceDecision
  gaps?: EvidenceGap[]
}

export interface EvidenceCheckBlock {
  v: 1
  type: 'evidence-check'
  props: EvidenceCheckProps
  fallback?: string
}

export interface TurnEvidenceSource {
  refId: string
  title: string
  kind: EvidenceSourceKind
  quoted?: boolean
  expiresAt?: string
  excerpt?: string
}

export type BindEvidenceResult =
  | { ok: true; props: EvidenceCheckProps }
  | { ok: false; code: 'EVIDENCE_SOURCE_UNBOUND'; missing: string[]; reason: string }

export interface BindEvidenceOptions {
  asOf?: string
}

export const EVIDENCE_MODES: readonly EvidenceMode[]
export const EVIDENCE_CONFLICT_POLICIES: readonly EvidenceConflictPolicy[]
export const EVIDENCE_SOURCE_KINDS: readonly EvidenceSourceKind[]
export const EVIDENCE_INTERNAL_SOURCE_KINDS: readonly EvidenceSourceKind[]
export const EVIDENCE_RELATIONS: readonly EvidenceRelation[]
export const EVIDENCE_DECISIONS: readonly EvidenceDecision[]
export const EVIDENCE_GAP_REASONS: readonly EvidenceGapReason[]
export const EVIDENCE_CHECK_LIMITS: Readonly<Record<string, number>>
export const evidenceSourceSchema: z.ZodType<EvidenceSource>
export const evidenceRefSchema: z.ZodType<EvidenceRef>
export const evidenceClaimSchema: z.ZodType<EvidenceClaim>
export const evidenceGapSchema: z.ZodType<EvidenceGap>
export const evidenceCheckPropsSchema: z.ZodType<EvidenceCheckProps>
export function isValidIsoDateOrDateTime(value: unknown): value is string
export function isEvidenceSourceExpired(
  source: Pick<EvidenceSource, 'expiresAt'>,
  asOf?: string,
): boolean
export function evaluateEvidenceCheck(
  props: EvidenceCheckProps,
  options?: { asOf?: string },
): EvidenceCheckProps & { overall: EvidenceDecision }
export function bindEvidenceCheckToTurnSources(
  props: EvidenceCheckProps,
  turnSources: ReadonlyMap<string, TurnEvidenceSource> | readonly TurnEvidenceSource[],
  options?: BindEvidenceOptions,
): BindEvidenceResult
export function evidenceCheckToMarkdown(block: EvidenceCheckBlock): string
export const evidenceCheckBlockSpec: BlockSpec<'evidence-check', EvidenceCheckProps>

export type ChatUiBlock =
  | CalloutBlock
  | InfoCardBlock
  | DataTableBlock
  | SourcesBlock
  | LinkPreviewBlock
  | MapBlock
  | EvidenceCheckBlock
export type ChatUiBlockType = ChatUiBlock['type']
export type ChatUiCatalogId =
  | 'callout@1'
  | 'info-card@1'
  | 'data-table@1'
  | 'sources@1'
  | 'link-preview@1'
  | 'map@1'
  | 'evidence-check@1'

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
  readonly authoritativeFallback?: boolean
  readonly limits?: Readonly<Record<string, number>>
}

export interface BlockDefinition<TType extends string = string, TProps = unknown> extends BlockSpec<
  TType,
  TProps
> {
  readonly id: `${TType}@${number}`
  readonly envelopeSchema: z.ZodType<BlockEnvelope<TType, TProps>>
  readonly authoritativeFallback: boolean
  readonly limits: Readonly<Record<string, number>>
}

export interface ParseBlockOptions {
  allowedIds?: readonly string[]
}

export type ParseBlockResult<TBlock = ChatUiBlock> =
  { ok: true; block: TBlock } | { ok: false; reason: string }

export interface ParseBlocksOptions extends ParseBlockOptions {
  maxBlocks?: number
}

export type ParseBlocksResult<TBlock = ChatUiBlock> =
  { ok: true; blocks: TBlock[] } | { ok: false; reason: string }

export interface Catalog<TBlock extends BlockEnvelope = ChatUiBlock> {
  readonly version: 1
  readonly definitions: readonly BlockDefinition[]
  readonly ids: readonly string[]
  readonly types: readonly string[]
  getDefinition(typeOrId: string): BlockDefinition | undefined
  filterCatalogIds(raw: unknown): string[]
  buildEnvelopeSchema(allowedIds?: readonly string[]): z.ZodTypeAny
  parseBlock(input: unknown, options?: ParseBlockOptions): ParseBlockResult<TBlock>
  parseBlocks(inputs: unknown, options?: ParseBlocksOptions): ParseBlocksResult<TBlock>
  toMarkdown(block: TBlock): string
  fallbackOf(block: TBlock): string
}

export function formatBlockId(type: string, version: number): string
export function parseBlockId(id: unknown): { type: string; version: number } | null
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
  typeof evidenceCheckBlockSpec,
]

export const CATALOG: Catalog<ChatUiBlock>
export const CATALOG_IDS: readonly ChatUiCatalogId[]
export const CATALOG_TYPES: readonly ChatUiBlockType[]

export function getBlockDefinition(typeOrId: string): BlockDefinition | undefined
export function filterCatalogIds(raw: unknown): ChatUiCatalogId[]
export function buildEnvelopeSchema(allowedIds?: readonly string[]): z.ZodTypeAny
export function parseBlock(
  input: unknown,
  options?: ParseBlockOptions,
): ParseBlockResult<ChatUiBlock>
export function parseBlocks(
  inputs: unknown,
  options?: ParseBlocksOptions,
): ParseBlocksResult<ChatUiBlock>
export function toMarkdown(block: ChatUiBlock): string
export function fallbackOf(block: ChatUiBlock): string

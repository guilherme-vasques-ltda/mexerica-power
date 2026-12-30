// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// SPI file-set member (see types.ts): records wire surface, attribution
// feedback, storage manifest. Import discipline: boundaries.test.ts rule (b).

import type { MemoryScope } from './types'

// --- Slot 4 — Records (desktop /memories* wire surface) ---------------------

export type MemoryViewer = {
  userId: string
  /** Membership already verified by the runtime's auth layer; tenancy
   * ENFORCEMENT inside the store remains the provider's job — a provider
   * that ignores viewer fields has a security bug (conformance-tested:
   * team A must never see team B). */
  teamId: string | null
  scope: MemoryScope
}

export type ListRecordsInput = {
  viewer: MemoryViewer
  /** Opaque provider-owned cursor from a previous page; null = first page.
   * Garbage cursors reset to page one — never throw (existing behavior). */
  cursor: string | null
  /** Pre-clamped by the runtime to 1..100 (default 50). */
  limit: number
  /** 'removed' lists tombstoned items for the restore surface. A provider
   * without tombstones returns an empty page — not an error. */
  state: 'live' | 'removed'
  /** Only live personal memories to check now ('stale') or soon. Ignored for the team. */
  freshness?: keyof CheckCounts
}

/** Neutral core of today's wire MemoryListItem — xtrace-parity by
 * construction. */
export type MemoryRecordItem = {
  id: string
  /** Open provider vocabulary primary (A5②): 'record', 'playbook', vendor
   * kinds. The closed fact|artifact|episode enum was xtrace vocabulary
   * leaking into the neutral core. */
  kind?: string
  /** Optional compat alias of `kind` for the frozen wire contract. */
  type?: 'fact' | 'artifact' | 'episode'
  /** One-line retrieval label for flat memories. Additive because legacy and
   * external-provider records may not have one. */
  title?: string
  text: string
  categories: string[]
  createdAt: string // ISO
  updatedAt: string // ISO
  convId: string | null
  userId: string | null
  appId: string | null
  groupIds: string[]
  disabledAt?: string
  disabledBy?: string
  /** Provider-shaped structured payload. The route spreads it verbatim onto
   * the wire object — `{ ...core, ...extra }` — which is how native keeps
   * today's `gene` field byte-compatible AND dual-emits `playbook` during the
   * rename window without polluting this neutral type. Desktop gates
   * rendering of such fields on the top-level `provider` field the runtime
   * stamps on every response. Keys must not shadow core fields (runtime drops
   * shadowing keys and logs). */
  extra?: Record<string, unknown>
}

export type MemoryRecordPage = {
  items: MemoryRecordItem[]
  nextCursor: string | null
  hasMore: boolean
}

export type PersonalRecallMode = 'off' | 'profile' | 'relevant'

export type PersonalRecallItem = {
  id: string
  mode: Exclude<PersonalRecallMode, 'off'>
  text: string
  updatedAt?: string
  stale?: boolean
}

type Owner = { userId: string; teamId: string }
type PersonalMemoryTask = Owner & { sessionId: string }
type PersonalMemoryMessage = PersonalMemoryTask & { messageId: string }
type PersonalMemoryDraft = { text: string; fingerprint: string }

export const PERSONAL_MEMORY_TEXT_LIMIT = 2000

/** Explicit owner confirmation from a signed-in private conversation. Never an agent tool. */
export type PersonalMessageMemory = {
  eligible(task: PersonalMemoryTask): Promise<boolean>
  draft(message: PersonalMemoryMessage): Promise<PersonalMemoryDraft | undefined>
  save(input: PersonalMemoryMessage & PersonalMemoryDraft): Promise<{
    memoryId: string
    existing: boolean
  } | null>
}

export type ControlViewer = Owner & { scope: MemoryScope; memoryId: string }
export type MemoryChange = { revision: number } & (
  | { action: 'correct'; text: string }
  | { action: 'validity'; validUntil: string | null }
  | { action: 'feedback'; feedback: 'useful' | 'wrong' | null }
  | { action: 'forget' }
)
/** One change to several personal memories. Never erases for good. */
export type MemoryBatch = {
  items: { id: string; revision: number }[]
  action: 'verify' | 'validity' | 'remove'
  validUntil?: string | null
}
export type MemoryBatchResult = { done: number; conflicts: string[] }
export type CheckCounts = Record<'stale' | 'soon', number>
export type ReviewItem = {
  id: string
  kind: 'stale' | 'duplicate' | 'conflict' | 'correction' | 'recurring'
  revision: number
  memoryId: string
  otherId?: string
  evidence: string[]
  suggestedText?: string
}
export type MethodCandidate = Pick<ReviewItem, 'memoryId' | 'revision' | 'evidence'> & {
  text: string
}
export type ScanFence = {
  revision?: number
  reviewSeq?: number
}
export type MemoryHistoryItem = {
  revision: number
  text: string
  at: string
  origin: string
  /** Internal bounds recorded by the correction. The public route strips them. */
  consultationWindow?: { from: Date; until: Date }
}
export type MemoryControls = {
  history(viewer: ControlViewer): Promise<MemoryHistoryItem[]>
  manage(viewer: ControlViewer, change: MemoryChange): Promise<void>
  manageMany(owner: Owner, batch: MemoryBatch): Promise<MemoryBatchResult>
  /** Live personal memories past their period, and those close to it. */
  checks(owner: Owner): Promise<CheckCounts>
  reviews(owner: Owner): Promise<ReviewItem[]>
  decide(
    owner: Owner,
    id: string,
    revision: number,
    action: 'accept' | 'dismiss',
  ): Promise<'archived' | 'corrected' | 'candidate' | 'dismissed'>
  candidates(owner: Owner): Promise<MethodCandidate[]>
  scan(owner: Owner, expected?: ScanFence): Promise<void>
}

export type PlaybookStamp = {
  methodId: string
  teamId: string
  memoryId: string
  sourceRevision: number
  sourceUpdatedAt?: string
}

/** One memory found by word, with only what a search result shows. */
export type FoundMemory = {
  id: string
  scope: MemoryScope
  title: string
  text: string
  updatedAt: string // ISO
}

export type PublishedGuidance = {
  id: string
  revision: number
  clauses: string[]
}

export type RecordsSurface = {
  /** Read-only recall for a verified conversation. Returns only current published guidance
   * visible to this reader under their recall preferences. No conversation content is passed. */
  publishedGuidance?(input: {
    teamId: string
    userId: string
    conversationId: string
    limit: number
  }): Promise<PublishedGuidance[]>
  /** Optional word search over what `list` serves this person in this team, newest first.
   * Every word must match; a memory restricted to one conversation is never returned. */
  search?(input: {
    userId: string
    teamId: string
    words: string[]
    limit: number
  }): Promise<FoundMemory[]>
  controls?: MemoryControls
  personalMessage?: PersonalMessageMemory
  /** Days without confirmation after which each type asks for a check. */
  shelfLifeDays?: Record<'fact' | 'artifact' | 'episode', number>
  /** Server maintenance only. Return method IDs whose source is definitively retired. */
  retiredPlaybooks?(stamps: PlaybookStamp[]): Promise<string[]>
  /** Explicit account controls. Never exposed as agent tools. */
  setPersonalRecall?(input: {
    userId: string
    teamId: string
    memoryId: string
    mode: PersonalRecallMode
  }): Promise<'ok' | 'missing' | 'invalid' | 'full'>
  /** Cheap opt-in check. Optionally require each selected record to retain that mode. */
  hasPersonalRecall?(
    input: { userId: string; teamId: string },
    selected?: PersonalRecallItem[],
  ): Promise<boolean>
  /** Only the selected personal records in one verified private task. */
  personalRecall?(input: {
    userId: string
    teamId: string
    query: string
    /** An unambiguous subject from the preceding private human turn, for lexical ranking. */
    subject?: string
  }): Promise<PersonalRecallItem[]>
  /** Import reviewed summaries into a private conversation pool, without promoting them to team facts. */
  importFacts?(input: {
    userId: string
    teamId: string
    conversationId: string
    facts: string[]
  }): Promise<void>
  /** Cursor conformance tier (A5⑦): 'strict' = complete + duplicate-free
   * (native); 'best-effort' = no infinite loops, eventual completeness
   * (page-number vendors, group-scoped walks). Surfaced in the capability
   * table. */
  cursorTier: 'strict' | 'best-effort'
  list(input: ListRecordsInput): Promise<MemoryRecordPage>
  get(id: string, viewer: MemoryViewer): Promise<MemoryRecordItem | null>
  /** Optional (A5①): read-only self-built providers are legal; desktop hides
   * delete when absent. When present it MUST remove the memory from the
   * provider's REAL store — for external residency that means the vendor API
   * call (xtrace precedent), never only a local flag. Local tombstoning is
   * fine iff the item stops being served everywhere except state:'removed'.
   * False = not found / not permitted. `opts.reason` is the human-stated
   * removal reason from DELETE /memories/:memoryId — the strongest negative
   * ground truth. The runtime forwards it VERBATIM (trimmed only): secret
   * redaction and length-capping are the provider store's job before
   * persisting (native precedent: deleteMemoryItem redacts and caps to 300
   * chars) — a runtime pre-pass would double-redact. Providers without a
   * reason column simply ignore it. */
  delete?(id: string, viewer: MemoryViewer, opts?: { reason?: string }): Promise<boolean>
  /** Optional soft-delete undo. Absent ⇒ the runtime 404s the restore
   * endpoint and desktop hides the affordance. */
  restore?(id: string, viewer: MemoryViewer): Promise<boolean>
}
// NOTE: no listIngestEvents. GET /memories/ingest/:sessionId is served
// entirely from the runtime's durable IngestOutcome snapshots
// (memory_runtime_ingest_events) — one less method for vendors, and learned
// events work even without a records slot.

// --- Optional feedback sink (one-way attribution push) ----------------------

/** Tiers a memory can reach in the runtime's measurement layer. Shared
 * vocabulary between the SPI's feedback digests and the runtime-owned
 * attribution store. Providers can RECEIVE tiers; they can never WRITE them.
 * Deliberate duplicate of memory-slots/attribution-types.ts (the SPI imports
 * nothing app-local); a compile-time assertion in runtime.ts locks the two
 * unions identical. */
export type AttributionTier =
  | 'recalled' // rode injected context passively (free signal)
  | 'fetched' // agent opened it via a memory tool (free signal)
  | 'considered' // judged: surfaced but not reflected in answer
  | 'applied' // judged: answer demonstrably used it
  | 'not_applicable' // judged contradicted/unused, or corrected by supersede

export type AttributionDigest = {
  /** Provider-scoped id — the provider's own memory id (no MemoryRef: the
   * batch is already addressed to its owner provider). */
  id: string
  lineage?: string
  tier: AttributionTier
  human?: 'helpful' | 'unhelpful' | 'wrong'
  at: string // ISO — no conversation content, no judge rationale, ever
}

export type AttributionSink = {
  /** Runtime pushes batches (daily job, fire-and-forget, fail-open) only for
   * memories owned by this provider. One-way: the scorecard reads exclusively
   * from memory_runtime_*; a provider can use digests to rank better next
   * turn — which is the point — but cannot touch past measurement. For
   * external residency, digests are consent-gated by the per-team switch. */
  onAttribution(batch: AttributionDigest[], opts: { signal: AbortSignal }): Promise<void>
}

// --- Storage manifest (A5⑧) -------------------------------------------------

/** Teardown manifest: what the provider's stores physically are. File-backed
 * providers satisfy the drop-by-prefix teardown rule with `paths` instead of
 * a Mongo prefix. */
export type MemoryStorageDescriptor = {
  kind: 'mongo' | 'file'
  collections?: string[]
  paths?: string[]
}

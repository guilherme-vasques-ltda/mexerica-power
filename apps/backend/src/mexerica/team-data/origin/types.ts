// The shapes the erasure of inherited data is built from (MEP-183): a domain knows its own
// collections and filters, and the executor runs every domain of a job through the same steps.
import type { ClientSession, ObjectId } from 'mongodb'

export type Kind = 'team' | 'account'

/** Who is erased: the id as the inherited code stores it, its ObjectId and the job's id. */
export type Target = { kind: Kind; id: string; oid: ObjectId; jobId: string; now: Date }

/** A thing outside this database a domain needs gone, such as a machine or a key. */
export type Ref = Record<string, string>

/** What a domain found, saved before anything is destroyed. Ids and counts, never secrets. */
export type Manifest = {
  counts: Record<string, number>
  refs?: Record<string, Ref[]>
}

/**
 * A change outside this database. `run` must be safe to repeat and resolves true only once the
 * other side confirmed it; false or a throw leaves it pending and holds the receipt.
 */
export type Effect = { key: string; run: () => Promise<boolean> }

export type Domain = {
  name: string
  kind: Kind
  /** Every collection it deletes from or updates; the catalog must say this domain erases it. */
  collections: readonly string[]
  /** Reads only: what it would erase. A dry run stops here. */
  discover: (target: Target) => Promise<Manifest>
  /**
   * Stops new writes; a string is a reason to wait, such as an ownership transfer. Runs in a
   * transaction that holds the job's lease: every write uses `session`, and anything outside this
   * database is an effect instead.
   */
  block?: (target: Target, manifest: Manifest, session: ClientSession) => Promise<string | void>
  effects?: (target: Target, manifest: Manifest) => Effect[]
  /**
   * Deletes its rows and fixes the shared documents, after every effect was confirmed. Runs in a
   * transaction that holds the job's lease: every write uses `session`.
   */
  erase: (target: Target, manifest: Manifest, session: ClientSession) => Promise<void>
  /** Rows still left for the target, by collection; all zero before the receipt. */
  residue: (target: Target, manifest: Manifest) => Promise<Record<string, number>>
  /** True when something appeared that the manifest does not name: the domain is found again. */
  stale?: (target: Target, manifest: Manifest) => Promise<boolean>
}

/** The row a job is about: a deleted team or an account deletion request. */
export type Parent = {
  kind: Kind
  collections: readonly string[]
  /** Whether this job's generation still holds: past its 30 days and not undone since. */
  check: (
    target: Target,
    generation: Date,
    parentsDone: boolean,
    session?: ClientSession,
  ) => Promise<ParentCheck>
  /**
   * Changes the generation's own row in every batch, in the job's transaction, so a restore or a
   * cancellation meanwhile conflicts with it. False when the generation no longer holds.
   */
  fence: (
    target: Target,
    generation: Date,
    parentsDone: boolean,
    session: ClientSession,
  ) => Promise<boolean>
  erase: (target: Target, generation: Date, session: ClientSession) => Promise<void>
  /** Written with the receipt, in its transaction. */
  complete?: (target: Target, generation: Date, session: ClientSession) => Promise<void>
  /**
   * At the due date, before the parent may go (MEP-1272): makes the row unidentifiable, in the
   * job's transaction, and returns the fields it cleared (none when already done).
   */
  anonymize?: (target: Target, generation: Date, session: ClientSession) => Promise<string[]>
  /** Then the copies of the identity kept elsewhere, outside the transaction; idempotent. */
  scrub?: (target: Target) => Promise<Record<string, number>>
  residue: (target: Target) => Promise<Record<string, number>>
}

export type ParentCheck = 'ok' | 'superseded' | 'too_early' | 'missing'

export type Plan = {
  domains: Domain[]
  parent: Parent
  /** Collections of this kind no domain erases yet: the parents wait for them. */
  pending: string[]
}
